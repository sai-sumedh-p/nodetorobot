// The ground floor of C++ programs in the lab. A program is a WebAssembly
// module; its threads are fibers that the page switches between whenever one
// of them has to wait. The functions below are the only way out of a program.
#pragma once
#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

#define N2R_IMPORT(name) __attribute__((import_module("n2r"), import_name(name)))
extern "C" {
N2R_IMPORT("op") void n2r_op(const char * json, size_t size);
N2R_IMPORT("send") void n2r_send(int kind, int a, int b, const uint8_t * data, size_t size);
N2R_IMPORT("now") double n2r_now();                               // milliseconds since the lab was started
N2R_IMPORT("sleep") void n2r_sleep(double ms);                    // lets others run
N2R_IMPORT("wait") int n2r_wait(const void * address, double ms); // until a wake, or the time is over (0)
N2R_IMPORT("wake") void n2r_wake(const void * address, int count);
N2R_IMPORT("spawn") void n2r_spawn(void * fiber);
N2R_IMPORT("fiber") int n2r_fiber();                              // 1 is the main thread
N2R_IMPORT("fault") void n2r_fault(int kind, const void * address, int size, const char * text, size_t length);
}

namespace n2r
{
// What the page can send to a program, and what a program sends as data.
enum Event { MSG = 1, SRV_REQ, SRV_RES, GOAL, CANCEL, ACCEPTED, FEEDBACK, RESULT, CANCELED, PARAM_SET, LIFECYCLE, SIGNAL, GRAPH };
enum Send { PUBLISH = 1, REQUEST, RESPONSE, SEND_GOAL, SEND_FEEDBACK, SEND_RESULT };

// Anything that receives events from the page.
struct Sink
{
  virtual ~Sink() = default;
  virtual void on(int kind, int a, int b, const uint8_t * data, size_t size) = 0;
};
int add(Sink * sink);
void remove(int id);

// Time in nanoseconds, with the processor time used since the last pause.
int64_t now_ns();
void charge(double microseconds);  // pretend to have worked this long
void pay();                        // let the clock catch up
void look_at_clock();
void peek(const char * text);       // checks a pointer the way the learner's own reads are checked

void sleep_ms(double ms);
bool wait_events(int64_t until_ns);  // until something happens; false when the time is over
void poke();                         // something happened
bool & running();                    // false after Ctrl+C or shutdown()

// A little JSON for the operations.
class Json
{
public:
  Json & key(const char * k);
  Json & operator()(const char * k, const std::string & v);
  Json & operator()(const char * k, const char * v) { return (*this)(k, std::string(v)); }
  Json & operator()(const char * k, int v);
  Json & operator()(const char * k, int64_t v);
  Json & operator()(const char * k, double v);
  Json & operator()(const char * k, bool v);
  Json & raw(const char * k, const std::string & json);
  std::string str() const { return "{" + s + "}"; }
  void send() const { auto t = str(); n2r_op(t.data(), t.size()); }

private:
  std::string s;
};
std::string quote(const std::string & s);
std::string number(double v);

// Arguments and settings of this program, given by the page at the start.
struct Setup
{
  struct Param { std::string node, name, type, text; std::vector<std::string> list; };
  struct Remap { std::string node, from, to; };
  std::vector<Param> params;
  std::vector<Remap> remaps;
  int level = 20;
  int64_t epoch = 0;  // when the lab was started, in nanoseconds since 1970
};
Setup & setup();
std::string expand(const std::string & name, const std::string & ns, const std::string & node);
std::string remap(const std::string & full, const std::string & ns, const std::string & node, const std::string & plain_node);
}  // namespace n2r
