// Fibers, waiting, threads and locks, and the watch on memory accesses.
#include "n2r/rt.hpp"

#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <semaphore.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <cxxabi.h>

#include <cmath>
#include <exception>
#include <map>
#include <memory>
#include <set>

extern "C" [[noreturn]] void __wrap_abort();
extern "C" void * __real_malloc(size_t);
extern "C" void __real_free(void *);

namespace n2r
{
static double cpu_us = 0;  // work done since the clock was last asked to move
static int fibers = 1;     // threads that are alive
static const char bell = 0;
static uint32_t rung = 0;  // counts what happened, so that no event is missed

int64_t now_ns() { return setup().epoch + static_cast<int64_t>(std::llround(n2r_now() * 1e6 + cpu_us * 1e3)); }
void charge(double us) { cpu_us += us; }
// Looking at the clock takes a moment, so a loop that waits for a time ends.
void look_at_clock() { charge(0.04); if (cpu_us > 400 && fibers < 2) pay(); }
void pay() { if (cpu_us > 0) { double ms = cpu_us / 1000; cpu_us = 0; n2r_sleep(ms); } }
void sleep_ms(double ms) { ms += cpu_us / 1000; cpu_us = 0; n2r_sleep(ms); }
void poke() { rung++; n2r_wake(&bell, 1 << 20); }
bool wait_events(int64_t until)
{
  uint32_t was = rung;
  pay();
  if (rung != was) return true;
  double left = until == INT64_MAX ? -1 : static_cast<double>(until - now_ns()) / 1e6;
  if (until != INT64_MAX && left <= 0) return false;
  return n2r_wait(&bell, until == INT64_MAX ? -1 : std::fmax(left, 0.001)) != 0;
}
bool & running() { static bool r = true; return r; }

static std::map<int, Sink *> & sinks() { static std::map<int, Sink *> m; return m; }
int add(Sink * s) { static int next = 0; sinks()[++next] = s; return next; }
void remove(int id) { sinks().erase(id); }

// ---- JSON ----
std::string quote(const std::string & s)
{
  std::string o = "\"";
  for (unsigned char c : s) {
    if (c == '"' || c == '\\') { o += '\\'; o += static_cast<char>(c); }
    else if (c < 32) { char b[8]; snprintf(b, sizeof b, "\\u%04x", c); o += b; }
    else o += static_cast<char>(c);
  }
  return o + "\"";
}
std::string number(double v) { if (!std::isfinite(v)) return "null"; char b[40]; snprintf(b, sizeof b, "%.17g", v); return b; }
Json & Json::key(const char * k) { if (!s.empty()) s += ","; s += quote(k) + ":"; return *this; }
Json & Json::operator()(const char * k, const std::string & v) { key(k); s += quote(v); return *this; }
Json & Json::operator()(const char * k, int v) { key(k); s += std::to_string(v); return *this; }
Json & Json::operator()(const char * k, int64_t v) { key(k); s += std::to_string(v); return *this; }
Json & Json::operator()(const char * k, double v) { key(k); s += number(v); return *this; }
Json & Json::operator()(const char * k, bool v) { key(k); s += v ? "true" : "false"; return *this; }
Json & Json::raw(const char * k, const std::string & j) { key(k); s += j; return *this; }

// ---- start-up settings ----
Setup & setup() { static Setup s; return s; }
static std::vector<std::string> cut(const std::string & s, char d) { std::vector<std::string> v; std::string c; for (char x : s) { if (x == d) { v.push_back(c); c.clear(); } else c += x; } v.push_back(c); return v; }

std::string expand(const std::string & name, const std::string & ns, const std::string & node)
{
  if (name.empty()) return name;
  if (name[0] == '/') return name;
  std::string base = ns == "/" ? "" : ns;
  if (name[0] == '~') return base + "/" + node + name.substr(1);
  return base + "/" + name;
}
std::string remap(const std::string & full, const std::string & ns, const std::string & node, const std::string & plain)
{
  for (auto & r : setup().remaps) {
    if (!r.node.empty() && r.node != plain && r.node != node) continue;
    if (r.from.rfind("__", 0) == 0) continue;
    if (expand(r.from, ns, node) == full) return expand(r.to, ns, node);
  }
  return full;
}

// ---- races, bad pointers and freed memory ----
enum Fault { SEGV = 1, RACE, FREED, OVERFLOW, DOUBLE_FREE, ABORT, OTHER_SIDE };
static bool watch_threads = false, watch_memory = false;
static std::map<const void *, int> owner;                 // locked mutex -> fiber
// Which threads touched an address, and which locks they all held (the method
// is called Eraser). The first thread may do what it likes: it is setting up.
struct Seen { int fiber; int other = 1; bool shared = false, changed = false; int told = 0; std::set<const void *> locks; };
static std::map<uintptr_t, Seen> * seen = nullptr;
struct Block { size_t size; bool freed; };
static std::map<uintptr_t, Block> * blocks = nullptr;
static bool inside = false;                               // our own code is not watched
static uint32_t work = 0, turn = 97, dice = 12345;

static void look(uintptr_t a, int size, bool write)
{
  if (inside) return;
  if (a < 1024) { inside = true; n2r_fault(SEGV, reinterpret_cast<void *>(a), write ? -size : size, "", 0); }
  if (watch_memory && blocks) {
    inside = true;
    auto it = blocks->upper_bound(a);
    if (it != blocks->begin()) {
      --it;
      uintptr_t end = it->first + it->second.size;
      if (a < end && it->second.freed) n2r_fault(FREED, reinterpret_cast<void *>(a), write ? -size : size, "", 0);
      else if (a + static_cast<uintptr_t>(size) > end && a < end + 32) n2r_fault(OVERFLOW, reinterpret_cast<void *>(a), write ? -size : size, "", 0);
    }
    inside = false;
  }
  if (watch_threads && fibers > 1) {
    inside = true;
    int me = n2r_fiber();
    if (!seen) seen = new std::map<uintptr_t, Seen>();
    auto [it, fresh] = seen->try_emplace(a, Seen{me, 1, false, false, 0, {}});
    Seen & s = it->second;
    if (!fresh && s.fiber != me) s.other = s.fiber;
    if (!fresh && (s.shared || s.fiber != me)) {
      std::set<const void *> mine;
      for (auto & [m, f] : owner) if (f == me) mine.insert(m);
      if (!s.shared) { s.shared = true; s.locks = mine; }
      else for (auto l = s.locks.begin(); l != s.locks.end();) l = mine.count(*l) ? std::next(l) : s.locks.erase(l);
      if (write) s.changed = true;
      // Both sides are reported: the access that was noticed, and the next one
      // to the same place by another thread.
      if (s.told > 0 && s.told != me) { s.told = -1; n2r_fault(OTHER_SIDE, reinterpret_cast<void *>(a), write ? -size : size, "", 0); }
      if (s.changed && s.locks.empty() && !s.told) { s.told = me; n2r_fault(RACE, reinterpret_cast<void *>(a), write ? -size : size, "", static_cast<size_t>(s.other)); }
      s.fiber = me;
    }
    inside = false;
  }
}
// For text that the learner hands to a log: is it still there?
void peek(const char * p) { if (p) look(reinterpret_cast<uintptr_t>(p), 1, false); }
// Called for every few instructions of the learner's code. It takes its time,
// about a nanosecond each, and lets other threads in at arbitrary places.
static inline void step()
{
  if (++work < turn) return;
  cpu_us += work * 0.001;
  work = 0;
  if (fibers > 1) {
    dice = dice * 1103515245u + 12345u;
    turn = 3 + (dice >> 16) % 160;
    if (!inside) { double ms = cpu_us / 1000; cpu_us = 0; n2r_sleep(ms); }
  } else {
    turn = 20000;
    if (cpu_us > 400 && !inside) pay();
  }
}
}  // namespace n2r

// What GCC's library prints when an exception is not caught.
[[noreturn]] static void last_words()
{
  auto * t = abi::__cxa_current_exception_type();
  std::string s = "terminate called without an active exception\n";
  if (t) {
    int st = 0;
    char * d = abi::__cxa_demangle(t->name(), nullptr, nullptr, &st);
    std::string n = d ? d : t->name();
    for (size_t p; (p = n.find("std::__2::")) != std::string::npos;) n.replace(p, 10, "std::");
    s = "terminate called after throwing an instance of '" + n + "'\n";
    try { throw; } catch (const std::exception & e) { s += std::string("  what():  ") + e.what() + "\n"; } catch (...) {}
  }
  fputs(s.c_str(), stderr);
  __wrap_abort();
}
__attribute__((constructor)) static void hook() { std::set_terminate(last_words); }

using namespace n2r;
extern "C" {
__attribute__((export_name("n2r_event"))) void n2r_event(int id, int kind, int a, int b, const uint8_t * p, size_t n)
{
  if (kind == SIGNAL) { running() = false; poke(); return; }
  auto it = sinks().find(id);
  bool was = inside;
  inside = true;  // events are only put down here, and handled by an executor
  if (it != sinks().end()) it->second->on(kind, a, b, p, n);
  inside = was;
  poke();
}
__attribute__((export_name("n2r_alloc"))) void * n2r_alloc(size_t n) { return __real_malloc(n); }
__attribute__((export_name("n2r_release"))) void n2r_release(void * p) { __real_free(p); }
__attribute__((export_name("n2r_watch"))) void n2r_watch(int threads, int memory) { watch_threads = threads; watch_memory = memory; if (memory && !blocks) { inside = true; blocks = new std::map<uintptr_t, Block>(); inside = false; } }
// Settings, one per line, fields separated by tabs.
__attribute__((export_name("n2r_setup"))) void n2r_setup(const char * text, size_t n)
{
  for (auto & line : cut(std::string(text, n), '\n')) {
    auto f = cut(line, '\t');
    if (f[0] == "level" && f.size() > 1) setup().level = atoi(f[1].c_str());
    if (f[0] == "epoch" && f.size() > 1) setup().epoch = atoll(f[1].c_str());
    if (f[0] == "remap" && f.size() > 3) setup().remaps.push_back({f[1], f[2], f[3]});
    if (f[0] == "param" && f.size() > 4) { Setup::Param p{f[1], f[2], f[3], f[4], {}}; for (size_t i = 5; i < f.size(); i++) p.list.push_back(f[i]); setup().params.push_back(p); }
  }
}

// The compiler puts these calls before each access to memory in the learner's
// code (AddressSanitizer's outlined checks).
#define WATCH(n) \
  void __asan_load##n(uintptr_t a) { look(a, n, false); step(); } \
  void __asan_store##n(uintptr_t a) { look(a, n, true); step(); }
WATCH(1) WATCH(2) WATCH(4) WATCH(8) WATCH(16)
void __asan_loadN(uintptr_t a, size_t n) { look(a, static_cast<int>(n), false); step(); }
void __asan_storeN(uintptr_t a, size_t n) { look(a, static_cast<int>(n), true); step(); }
void * __asan_memcpy(void * d, const void * s, size_t n) { if (n) { look(reinterpret_cast<uintptr_t>(s), static_cast<int>(n), false); look(reinterpret_cast<uintptr_t>(d), static_cast<int>(n), true); charge(static_cast<double>(n) / 10000.0); } step(); return memcpy(d, s, n); }
void * __asan_memmove(void * d, const void * s, size_t n) { if (n) { look(reinterpret_cast<uintptr_t>(s), static_cast<int>(n), false); look(reinterpret_cast<uintptr_t>(d), static_cast<int>(n), true); charge(static_cast<double>(n) / 10000.0); } step(); return memmove(d, s, n); }
void * __asan_memset(void * d, int c, size_t n) { if (n) { look(reinterpret_cast<uintptr_t>(d), static_cast<int>(n), true); charge(static_cast<double>(n) / 10000.0); } step(); return memset(d, c, n); }
void __asan_handle_no_return() {}
void __asan_init() {}
void __asan_version_mismatch_check_v8() {}
void __asan_poison_memory_region(const volatile void *, size_t) {}
void __asan_unpoison_memory_region(const volatile void *, size_t) {}
int __asan_address_is_poisoned(const volatile void *) { return 0; }
void __sanitizer_annotate_contiguous_container(const void *, const void *, const void *, const void *) {}
void __sanitizer_annotate_double_ended_contiguous_container(const void *, const void *, const void *, const void *, const void *, const void *) {}
int __sanitizer_verify_contiguous_container(const void *, const void *, const void *) { return 1; }
int __sanitizer_verify_double_ended_contiguous_container(const void *, const void *, const void *, const void *) { return 1; }

// ---- memory ----
void * __wrap_malloc(size_t n)
{
  charge(0.05 + static_cast<double>(n) / 40000.0);  // new pages cost time, too
  if (!watch_memory || inside) {
    void * p = __real_malloc(n);
    if (seen && !inside) { inside = true; auto a = reinterpret_cast<uintptr_t>(p); seen->erase(seen->lower_bound(a), seen->lower_bound(a + n)); inside = false; }
    return p;
  }
  inside = true;
  auto * p = static_cast<char *>(__real_malloc(n + 48));
  auto a = reinterpret_cast<uintptr_t>(p) + 16;
  (*blocks)[a] = {n, false};
  inside = false;
  return reinterpret_cast<void *>(a);
}
void __wrap_free(void * p)
{
  if (!p) return;
  charge(0.03);
  if (watch_memory && !inside) {
    inside = true;
    auto it = blocks->find(reinterpret_cast<uintptr_t>(p));
    if (it != blocks->end()) {
      if (it->second.freed) n2r_fault(DOUBLE_FREE, p, 0, "", 0);
      it->second.freed = true;  // never handed out again, so late readers are noticed
      inside = false;
      return;
    }
    inside = false;
  }
  __real_free(p);
}
void * __wrap_calloc(size_t n, size_t m) { void * p = __wrap_malloc(n * m); if (p) memset(p, 0, n * m); return p; }
void * __wrap_realloc(void * p, size_t n)
{
  if (!p) return __wrap_malloc(n);
  void * q = __wrap_malloc(n);
  size_t old = n;
  if (watch_memory && blocks) { auto it = blocks->find(reinterpret_cast<uintptr_t>(p)); if (it != blocks->end()) old = it->second.size; }
  if (q) { memcpy(q, p, old < n ? old : n); __wrap_free(p); }
  return q;
}

// ---- threads ----
// An exception that nobody catches ends the program, with a message.
int __real___main_void();
int __wrap___main_void() { try { return __real___main_void(); } catch (...) { std::terminate(); } }
struct Fiber { std::function<void()> run; };
__attribute__((export_name("n2r_run"))) void n2r_run(Fiber * f) { fibers++; try { std::unique_ptr<Fiber> own(f); own->run(); } catch (...) { std::terminate(); } fibers--; }
struct Thread { void * (*fn)(void *); void * arg; void * result = nullptr; bool done = false; bool detached = false; };
static std::map<int, Thread *> threads;

int pthread_create(pthread_t * t, const pthread_attr_t *, void * (*fn)(void *), void * arg)
{
  auto * me = new Thread{fn, arg};
  *t = reinterpret_cast<pthread_t>(me);
  n2r_spawn(new Fiber{[me] {
    threads[n2r_fiber()] = me;
    me->result = me->fn(me->arg);
    threads.erase(n2r_fiber());
    me->done = true;
    n2r_wake(me, 1 << 20);
    if (me->detached) delete me;
  }});
  return 0;
}
int pthread_join(pthread_t t, void ** r) { auto * me = reinterpret_cast<Thread *>(t); pay(); while (!me->done) n2r_wait(me, -1); if (r) *r = me->result; delete me; return 0; }
int pthread_detach(pthread_t t) { auto * me = reinterpret_cast<Thread *>(t); if (me->done) delete me; else me->detached = true; return 0; }
pthread_t pthread_self() { auto it = threads.find(n2r_fiber()); static Thread main_thread{}; return reinterpret_cast<pthread_t>(it == threads.end() ? &main_thread : it->second); }
int pthread_equal(pthread_t a, pthread_t b) { return a == b; }
int sched_yield() { charge(0.5); pay(); return 0; }

// A lock is a word in the mutex: 0 is free, otherwise the fiber that has it.
struct Lock { int by; int depth; int kind; };
static Lock * lock_of(pthread_mutex_t * m) { static_assert(sizeof(pthread_mutex_t) >= sizeof(Lock)); return reinterpret_cast<Lock *>(m); }
int pthread_mutexattr_init(pthread_mutexattr_t * a) { memset(a, 0, sizeof *a); return 0; }
int pthread_mutexattr_destroy(pthread_mutexattr_t *) { return 0; }
int pthread_mutexattr_settype(pthread_mutexattr_t * a, int kind) { *reinterpret_cast<int *>(a) = kind; return 0; }
int pthread_mutex_init(pthread_mutex_t * m, const pthread_mutexattr_t * a) { memset(m, 0, sizeof *m); if (a) lock_of(m)->kind = *reinterpret_cast<const int *>(a); return 0; }
int pthread_mutex_destroy(pthread_mutex_t *) { return 0; }
int pthread_mutex_trylock(pthread_mutex_t * m)
{
  auto * l = lock_of(m); int me = n2r_fiber();
  if (l->by == me && l->kind == PTHREAD_MUTEX_RECURSIVE) { l->depth++; return 0; }
  if (l->by) return EBUSY;
  l->by = me; l->depth = 1; inside = true; owner[m] = me; inside = false; return 0;
}
int pthread_mutex_lock(pthread_mutex_t * m) { charge(0.03); while (pthread_mutex_trylock(m)) { pay(); if (lock_of(m)->by) n2r_wait(m, -1); } return 0; }
int pthread_mutex_unlock(pthread_mutex_t * m) { auto * l = lock_of(m); if (l->depth > 1) { l->depth--; return 0; } l->by = 0; l->depth = 0; inside = true; owner.erase(m); inside = false; n2r_wake(m, 1); return 0; }
static double left(const struct timespec * t) { return (static_cast<double>(t->tv_sec) * 1e9 + static_cast<double>(t->tv_nsec) - static_cast<double>(now_ns())) / 1e6; }
int pthread_mutex_timedlock(pthread_mutex_t * m, const struct timespec * t) { while (pthread_mutex_trylock(m)) { pay(); double ms = left(t); if (ms <= 0) return ETIMEDOUT; if (lock_of(m)->by) n2r_wait(m, ms); } return 0; }

int pthread_cond_init(pthread_cond_t * c, const pthread_condattr_t *) { memset(c, 0, sizeof *c); return 0; }
int pthread_cond_destroy(pthread_cond_t *) { return 0; }
int pthread_condattr_init(pthread_condattr_t *) { return 0; }
int pthread_condattr_destroy(pthread_condattr_t *) { return 0; }
int pthread_condattr_setclock(pthread_condattr_t *, clockid_t) { return 0; }
int pthread_cond_signal(pthread_cond_t * c) { n2r_wake(c, 1); return 0; }
int pthread_cond_broadcast(pthread_cond_t * c) { n2r_wake(c, 1 << 20); return 0; }
int pthread_cond_wait(pthread_cond_t * c, pthread_mutex_t * m) { double us = cpu_us; cpu_us = 0; pthread_mutex_unlock(m); n2r_wait(c, -1); cpu_us += us; pthread_mutex_lock(m); return 0; }
int pthread_cond_timedwait(pthread_cond_t * c, pthread_mutex_t * m, const struct timespec * t) { double ms = left(t); if (ms <= 0) return ETIMEDOUT; pthread_mutex_unlock(m); int ok = n2r_wait(c, ms); pthread_mutex_lock(m); return ok ? 0 : ETIMEDOUT; }

struct Rw { int readers; int writer; };
int pthread_rwlock_init(pthread_rwlock_t * l, const pthread_rwlockattr_t *) { memset(l, 0, sizeof *l); return 0; }
int pthread_rwlock_destroy(pthread_rwlock_t *) { return 0; }
int pthread_rwlock_rdlock(pthread_rwlock_t * l) { auto * r = reinterpret_cast<Rw *>(l); while (r->writer) n2r_wait(l, -1); r->readers++; return 0; }
int pthread_rwlock_tryrdlock(pthread_rwlock_t * l) { auto * r = reinterpret_cast<Rw *>(l); if (r->writer) return EBUSY; r->readers++; return 0; }
int pthread_rwlock_wrlock(pthread_rwlock_t * l) { auto * r = reinterpret_cast<Rw *>(l); while (r->writer || r->readers) n2r_wait(l, -1); r->writer = 1; return 0; }
int pthread_rwlock_trywrlock(pthread_rwlock_t * l) { auto * r = reinterpret_cast<Rw *>(l); if (r->writer || r->readers) return EBUSY; r->writer = 1; return 0; }
int pthread_rwlock_unlock(pthread_rwlock_t * l) { auto * r = reinterpret_cast<Rw *>(l); if (r->writer) r->writer = 0; else r->readers--; n2r_wake(l, 1 << 20); return 0; }

// Values that belong to one thread.
static std::map<pthread_key_t, void (*)(void *)> keys;
static std::map<std::pair<int, pthread_key_t>, void *> values;
int pthread_key_create(pthread_key_t * k, void (*d)(void *)) { static pthread_key_t next = 0; *k = next++; keys[*k] = d; return 0; }
int pthread_key_delete(pthread_key_t k) { keys.erase(k); return 0; }
void * pthread_getspecific(pthread_key_t k) { auto it = values.find({n2r_fiber(), k}); return it == values.end() ? nullptr : it->second; }
int pthread_setspecific(pthread_key_t k, const void * v) { values[{n2r_fiber(), k}] = const_cast<void *>(v); return 0; }
int pthread_once(pthread_once_t * o, void (*fn)()) { auto * s = reinterpret_cast<int *>(o); if (*s == 0) { *s = 1; fn(); } return 0; }

// ---- time ----
int __wrap_clock_gettime(clockid_t, struct timespec * t) { look_at_clock(); int64_t n = now_ns(); t->tv_sec = n / 1000000000; t->tv_nsec = static_cast<long>(n % 1000000000); return 0; }
int __wrap_nanosleep(const struct timespec * t, struct timespec *) { sleep_ms(static_cast<double>(t->tv_sec) * 1e3 + static_cast<double>(t->tv_nsec) / 1e6); return 0; }
int __wrap_clock_nanosleep(clockid_t, int flags, const struct timespec * t, struct timespec *) { double ms = static_cast<double>(t->tv_sec) * 1e3 + static_cast<double>(t->tv_nsec) / 1e6; if (flags) ms -= static_cast<double>(now_ns()) / 1e6; if (ms > 0) sleep_ms(ms); else pay(); return 0; }
int __wrap_usleep(useconds_t us) { sleep_ms(us / 1000.0); return 0; }
unsigned __wrap_sleep(unsigned s) { sleep_ms(s * 1000.0); return 0; }

[[noreturn]] void __wrap_abort() { n2r_fault(ABORT, nullptr, 0, "", 0); __builtin_trap(); }
}

// libc++ calls this when one of its checks fails, for example for v[10] on a
// vector with three elements.
extern "C" [[noreturn]] void n2r_assert(const char * text)
{
  std::string s = text;
  auto a = s.find("assertion "), b = s.find(" failed: ");
  std::string file = s.substr(0, s.find(':'));
  file = file.substr(file.rfind("__") == std::string::npos ? 0 : file.rfind('/') + 1);
  if (a != std::string::npos && b != std::string::npos) fprintf(stderr, "%s: Assertion '%s' failed: %s", file.c_str(), s.substr(a + 10, b - a - 10).c_str(), s.substr(b + 9).c_str());
  else fprintf(stderr, "%s\n", text);
  __wrap_abort();
}
