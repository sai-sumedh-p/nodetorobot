// Executors, rates and the life of a program.
#include "node_impl.hpp"

using n2r::Json;
namespace rclcpp
{
// ---- executors ----
bool Executor::one(int64_t until)
{
  int64_t due = until;
  std::shared_ptr<Entity> best;
  std::shared_ptr<Node> home;
  for (auto & w : nodes_) {
    auto n = w.lock();
    if (!n) continue;
    auto & i = n->impl();
    if (i.group->free() && !i.work.empty()) { auto f = i.work.pop(); i.group->busy = true; f(); i.group->busy = false; n2r::poke(); return true; }
    std::erase_if(i.entities, [](auto & e) { return e.expired(); });
    for (auto & x : i.entities) {
      auto e = x.lock();
      if (!e || (e->group && !e->group->free())) continue;
      if (e->ready()) { if (!best || e->order < best->order) { best = e; home = n; } } else due = std::min(due, e->due());
    }
  }
  if (!best) return n2r::wait_events(due), false;
  auto g = best->group;
  if (g) g->busy = true;
  struct Done { CallbackGroup::SharedPtr g; ~Done() { if (g) g->busy = false; n2r::poke(); } } done{g};
  auto f = best->take();
  n2r::charge(3);
  if (f) f();
  n2r::pay();
  return true;
}
void Executor::remove_node(const Node::SharedPtr & n, bool) { std::erase_if(nodes_, [&](auto & w) { auto x = w.lock(); return !x || x == n; }); }
void Executor::run() { while (!stop_ && n2r::running()) one(INT64_MAX); }
void Executor::spin_some(std::chrono::nanoseconds max)
{
  int64_t end = max.count() > 0 ? n2r::now_ns() + max.count() : INT64_MAX;
  n2r::charge(2);
  n2r::pay();
  for (int k = 0; k < 1000 && n2r::running() && n2r::now_ns() < end; k++) if (!one(n2r::now_ns())) return;
}
void Executor::spin_once(std::chrono::nanoseconds t) { int64_t end = t.count() < 0 ? INT64_MAX : n2r::now_ns() + t.count(); while (n2r::running() && !stop_) { if (one(end)) return; if (n2r::now_ns() >= end) return; } }
void executors::SingleThreadedExecutor::spin() { if (spinning_) throw std::runtime_error("spin() called while already spinning"); spinning_ = true; run(); spinning_ = false; }
void executors::MultiThreadedExecutor::spin()
{
  if (spinning_) throw std::runtime_error("spin() called while already spinning");
  spinning_ = true;
  std::vector<std::thread> t;
  for (size_t i = 1; i < n_; i++) t.emplace_back([this] { run(); });
  run();
  for (auto & x : t) x.join();
  spinning_ = false;
}

static bool started = false;
void init(int, char const * const *) { if (started) throw std::runtime_error("context is already initialized"); started = true; Json()("op", "init").send(); }
bool ok() { static unsigned n = 0; n2r::charge(0.02); if (!(++n & 63)) n2r::pay(); return started && n2r::running(); }
bool shutdown() { n2r::running() = false; n2r::poke(); return true; }
void spin(const Node::SharedPtr & n) { executors::SingleThreadedExecutor e; e.add_node(n); e.spin(); }
void spin(Executor & e) { e.spin(); }
void spin_some(const Node::SharedPtr & n) { executors::SingleThreadedExecutor e; e.add_node(n); e.spin_some(); }
}  // namespace rclcpp
