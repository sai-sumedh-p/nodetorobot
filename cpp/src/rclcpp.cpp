// The parts of rclcpp that do not depend on message types.
#include "rclcpp/rclcpp.hpp"

#include "n2r/graph.hpp"
#include "node_impl.hpp"

#include <cstring>

#include <stdarg.h>
#include <stdlib.h>

#include <deque>
#include <set>

using n2r::Json;

namespace rclcpp
{
static std::set<Node::Impl *> & all_nodes() { static std::set<Node::Impl *> s; return s; }

struct Queue::Impl { size_t depth; std::deque<std::function<void()>> q; };
Queue::Queue(size_t depth) : i_(new Impl{depth ? depth : 1, {}}) {}
Queue::~Queue() = default;
void Queue::push(std::function<void()> f) { if (i_->q.size() >= i_->depth) i_->q.pop_front(); i_->q.push_back(std::move(f)); }
std::function<void()> Queue::pop() { if (i_->q.empty()) return {}; auto f = std::move(i_->q.front()); i_->q.pop_front(); return f; }
bool Queue::empty() const { return i_->q.empty(); }

std::string to_string(ParameterType t)
{
  static const char * n[] = {"not set", "bool", "integer", "double", "string", "byte_array", "bool_array", "integer_array", "double_array", "string_array"};
  return n[t];
}
std::string value_json(const ParameterValue & v)
{
  std::string s = std::visit([](const auto & x) -> std::string {
    using T = std::decay_t<decltype(x)>;
    if constexpr (std::is_same_v<T, std::monostate>) return "null";
    else if constexpr (std::is_same_v<T, bool>) return x ? "true" : "false";
    else if constexpr (std::is_same_v<T, int64_t>) return std::to_string(x);
    else if constexpr (std::is_same_v<T, double>) return n2r::number(x);
    else if constexpr (std::is_same_v<T, std::string>) return n2r::quote(x);
    else {
      std::string o = "[";
      for (size_t i = 0; i < x.size(); i++) {
        if (i) o += ",";
        using E = typename T::value_type;
        if constexpr (std::is_same_v<E, bool>) o += x[i] ? "true" : "false";
        else if constexpr (std::is_same_v<E, double>) o += n2r::number(x[i]);
        else if constexpr (std::is_same_v<E, std::string>) o += n2r::quote(x[i]);
        else o += std::to_string(x[i]);
      }
      return o + "]";
    }
  }, v.raw());
  return "{\"t\":" + n2r::quote(to_string(v.get_type())) + ",\"v\":" + s + "}";
}
std::string Parameter::value_to_string() const { auto j = value_json(value_); auto a = j.find("\"v\":"); auto s = j.substr(a + 4, j.size() - a - 5); return s.size() > 1 && s[0] == '"' ? s.substr(1, s.size() - 2) : s; }
ParameterValue read_value(const std::string & type, const std::string & text, const std::vector<std::string> & list)
{
  if (type == "bool") return ParameterValue(text == "true");
  if (type == "integer") return ParameterValue(static_cast<int64_t>(atoll(text.c_str())));
  if (type == "double") return ParameterValue(atof(text.c_str()));
  if (type == "string") return ParameterValue(text);
  if (type == "bool_array") { std::vector<bool> v; for (auto & s : list) v.push_back(s == "true"); return ParameterValue(v); }
  if (type == "integer_array") { std::vector<int64_t> v; for (auto & s : list) v.push_back(atoll(s.c_str())); return ParameterValue(v); }
  if (type == "double_array") { std::vector<double> v; for (auto & s : list) v.push_back(atof(s.c_str())); return ParameterValue(v); }
  if (type == "string_array") return ParameterValue(list);
  return ParameterValue();
}

std::string QoS::json() const
{
  Json j;
  j("reliability", rel_ == ReliabilityPolicy::BestEffort ? "best_effort" : "reliable")("durability", dur_ == DurabilityPolicy::TransientLocal ? "transient_local" : "volatile")("history", all_ ? "keep_all" : "keep_last")("depth", static_cast<int>(depth_));
  if (deadline_ > 0) j("deadline", deadline_);
  if (lifespan_ > 0) j("lifespan", lifespan_);
  return j.str();
}

// ---- timers ----
TimerBase::TimerBase(std::chrono::nanoseconds p, std::function<void(TimerBase &)> f, CallbackGroup::SharedPtr g, std::shared_ptr<Clock> c)
: Entity(std::move(g), 0), period_(p.count()), f_(std::move(f)), clock_(std::move(c))
{
  if (p.count() < 0) throw std::invalid_argument("timer period cannot be negative");
  next_ = clock_ns() + period_;
}
std::function<void()> TimerBase::take()
{
  // A late timer runs once, and then keeps to its old rhythm.
  int64_t now = clock_ns();
  next_ += period_;
  if (next_ <= now) next_ += period_ > 0 ? ((now - next_) / period_ + 1) * period_ : 1;
  return [this] { f_(*this); };
}
int64_t TimerBase::due() { if (off_) return INT64_MAX; return clock_ && clock_->sim ? n2r::now_ns() + std::max<int64_t>(1000000, next_ - *clock_->sim) : next_; }
bool Rate::sleep()
{
  int64_t next = last_ + period_, now = n2r::now_ns();
  last_ = next;
  if (now >= next) { if (now > next + period_) last_ = now; n2r::pay(); return false; }
  n2r::sleep_ms(static_cast<double>(next - now) / 1e6);
  return true;
}

// ---- logging ----
static std::map<std::string, int> & levels() { static std::map<std::string, int> m; return m; }
void Logger::set_level(Level l) const { levels()[name_] = static_cast<int>(l); }
}  // namespace rclcpp
namespace n2r
{
static const char * level_name(int l) { return l >= 50 ? "fatal" : l >= 40 ? "error" : l >= 30 ? "warn" : l >= 20 ? "info" : "debug"; }
bool log_on(int level, const rclcpp::Logger & l) { auto it = rclcpp::levels().find(l.get_name()); return level >= (it != rclcpp::levels().end() && it->second ? it->second : setup().level); }
void log_out(int level, const rclcpp::Logger & l, const std::string & text) { charge(35); Json j; j("op", "log")("name", l.get_name())("level", level_name(level))("text", text); if (l.node()) j("n", l.node()); j.send(); }
void logf(int level, const rclcpp::Logger & l, const char * f, ...)
{
  va_list a, b;
  va_start(a, f);
  va_copy(b, a);
  // Look at each %s before it is read, like AddressSanitizer does.
  va_list c;
  va_copy(c, a);
  for (const char * p = f; *p; p++) {
    if (*p != '%') continue;
    int longs = 0;
    for (p++; *p && strchr("-+ #0123456789.*lhzjt", *p); p++) { if (*p == '*') (void)va_arg(c, int); if (*p == 'l') longs++; if (*p == 'z' || *p == 'j' || *p == 't') longs = *p == 'j' ? 2 : longs; }
    if (!*p) break;
    if (*p == 's') peek(va_arg(c, const char *));
    else if (strchr("eEfFgGaA", *p)) (void)va_arg(c, double);
    else if (strchr("dixXuoc", *p)) { if (longs > 1) (void)va_arg(c, long long); else (void)va_arg(c, long); }
    else if (*p == 'p') (void)va_arg(c, void *);
  }
  va_end(c);
  int n = vsnprintf(nullptr, 0, f, a);
  va_end(a);
  std::string s(n > 0 ? static_cast<size_t>(n) : 0, ' ');
  if (n > 0) vsnprintf(s.data(), s.size() + 1, f, b);
  va_end(b);
  log_out(level, l, s);
}
bool log_due(int64_t & last, int64_t ms) { int64_t now = now_ns(); if (last && now - last < ms * 1000000) return false; last = now; return true; }
}  // namespace n2r

namespace rclcpp
{
// ---- the graph, as the page describes it ----
GraphInfo::GraphInfo() { Json()("op", "watch_graph")("e", n2r::add(this)).send(); }
void GraphInfo::on(int, int, int, const uint8_t * p, size_t n)
{
  nodes.clear(); topics.clear(); services.clear(); actions.clear();
  std::vector<std::string> f(1);
  auto line = [&] {
    if (f[0] == "node") nodes.push_back(f[1]);
    if (f[0] == "topic") topics.push_back({f[1], std::vector<std::string>(f.begin() + 4, f.end()), atoi(f[2].c_str()), atoi(f[3].c_str())});
    if (f[0] == "service") services.insert(f[1]);
    if (f[0] == "action") actions.insert(f[1]);
    f.assign(1, "");
  };
  for (size_t i = 0; i < n; i++) { char c = static_cast<char>(p[i]); if (c == '\n') line(); else if (c == '\t') f.emplace_back(); else f.back() += c; }
}
GraphInfo & graph() { static GraphInfo g; return g; }

struct ClockSub : Entity
{
  std::shared_ptr<int64_t> t;
  ClockSub(int node, std::shared_ptr<int64_t> t) : Entity(nullptr, 1), t(std::move(t)) { Json()("op", "sub")("n", node)("e", id)("topic", "/clock")("type", "rosgraph_msgs/msg/Clock").raw("qos", R"({"reliability":"best_effort","depth":1})").send(); }
  ~ClockSub() override { Json()("op", "drop")("e", id).send(); }
  void on(int, int, int, const uint8_t * p, size_t n) override { builtin_interfaces::msg::Time m; n2r::unpack(p, n, m); *t = static_cast<int64_t>(m.sec) * 1000000000 + m.nanosec; }
};
void Node::Impl::sim(bool on) { if (!on) { clock->sim = nullptr; clock_sub = nullptr; } else if (!clock->sim) { clock->sim = std::make_shared<int64_t>(0); clock_sub = std::make_shared<ClockSub>(id, clock->sim); } }

Node::Node(const std::string & name, const std::string & ns, const NodeOptions & o) : i_(new Impl)
{
  if (!n2r::running() && !ok()) throw std::runtime_error("failed to initialize rcl node: the given context is not valid, either rcl_init() was not called or rcl_shutdown() was called.");
  auto & i = *i_;
  i.plain = i.name = name;
  i.ns = ns.empty() ? "/" : ns[0] == '/' ? ns : "/" + ns;
  i.options = o;
  for (auto & r : n2r::setup().remaps) {
    if (!r.node.empty() && r.node != name) continue;
    if (r.from == "__node" || r.from == "__name") i.name = r.to;
    if (r.from == "__ns") i.ns = r.to;
  }
  auto bad = i.name.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_");
  if (i.name.empty() || bad != std::string::npos) throw exceptions::InvalidNodeNameError("Invalid node name: node name must not contain characters other than alphanumerics or '_':\n  '" + i.name + "'\n   " + std::string(bad == std::string::npos ? 0 : bad, ' ') + "^");
  i.full = (i.ns == "/" ? "" : i.ns) + "/" + i.name;
  i.id = n2r::add(&i);
  all_nodes().insert(&i);
  Json()("op", "node")("n", i.id)("name", i.name)("ns", i.ns)("base", name).send();
  Json()("op", "params")("n", i.id)("e", i.id).send();
  for (auto & p : o.parameter_overrides()) i.overrides[p.get_name()] = p.get_parameter_value();
  for (auto & p : n2r::setup().params) {
    bool all = p.node.empty() || p.node == "/**";
    if (all || p.node == i.name || p.node == name || p.node == i.full || (p.node.rfind("/**/", 0) == 0 && p.node.substr(4) == i.name)) i.overrides[p.name] = read_value(p.type, p.text, p.list);
  }
  declare_parameter("use_sim_time", false);
  if (i.overrides.count("use_sim_time")) i.sim(get_parameter("use_sim_time").as_bool());
  if (o.automatically_declare_parameters_from_overrides()) for (auto & [k, v] : std::map<std::string, ParameterValue>(i.overrides)) if (!has_parameter(k)) declare(k, v, {}, false);
}
Node::~Node() { all_nodes().erase(i_.get()); n2r::remove(i_->id); Json()("op", "destroy")("n", i_->id).send(); }
const char * Node::get_name() const { return i_->name.c_str(); }
const char * Node::get_namespace() const { return i_->ns.c_str(); }
const char * Node::get_fully_qualified_name() const { return i_->full.c_str(); }
Logger Node::get_logger() const { std::string n = i_->ns == "/" ? "" : i_->ns.substr(1) + "."; for (auto & c : n) if (c == '/') c = '.'; return Logger(n + i_->name, i_->id); }
Clock::SharedPtr Node::get_clock() const { return i_->clock; }
const NodeOptions & Node::get_node_options() const { return i_->options; }
int Node::id() const { return i_->id; }
void Node::attach(const std::shared_ptr<Entity> & e) { i_->entities.push_back(e); n2r::poke(); }
CallbackGroup::SharedPtr Node::pick(const CallbackGroup::SharedPtr & g) const { return g ? g : i_->group; }
CallbackGroup::SharedPtr Node::create_callback_group(CallbackGroupType t, bool) { return std::make_shared<CallbackGroup>(t); }
std::string Node::resolve(const std::string & t) const
{
  if (t.empty()) throw std::runtime_error("Invalid topic name: topic name must not be empty string");
  auto bad = t.find_first_not_of("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_/~{}");
  if (bad != std::string::npos) throw std::runtime_error("Invalid topic name: topic name must not contain characters other than alphanumerics, '_', '~', '{', or '}':\n  '" + t + "'\n   " + std::string(bad, ' ') + "^");
  return n2r::remap(n2r::expand(t, i_->ns, i_->name), i_->ns, i_->name, i_->plain);
}
TimerBase::SharedPtr Node::timer(std::chrono::nanoseconds t, std::function<void(TimerBase &)> f, CallbackGroup::SharedPtr g, bool ros) { auto x = std::make_shared<TimerBase>(t, std::move(f), pick(g), ros ? i_->clock : nullptr); attach(x); return x; }

ParameterValue Node::declare(const std::string & n, const ParameterValue & v, const rcl_interfaces::msg::ParameterDescriptor & d, bool ignore, ParameterType want)
{
  auto & i = *i_;
  if (n.empty()) throw std::runtime_error("parameter name must not be empty");
  if (i.params.count(n)) throw exceptions::ParameterAlreadyDeclaredException("parameter '" + n + "' has already been declared");
  if (want == PARAMETER_NOT_SET) want = v.get_type();
  ParameterValue x = v;
  auto it = i.overrides.find(n);
  if (!ignore && it != i.overrides.end()) x = it->second;
  if (!d.dynamic_typing && want != PARAMETER_NOT_SET && x.get_type() != PARAMETER_NOT_SET && x.get_type() != want) throw exceptions::InvalidParameterTypeException(n, "Wrong parameter type, parameter {" + n + "} is of type {" + to_string(want) + "}, setting it to {" + to_string(x.get_type()) + "} is not allowed.");
  if (x.get_type() == PARAMETER_NOT_SET && want != PARAMETER_NOT_SET) throw std::runtime_error("Statically typed parameter '" + n + "' must be initialized.");
  auto & e = i.params[n] = {x, d, want};
  i.tell("declare", n, e);
  return x;
}
bool Node::has_parameter(const std::string & n) const { return i_->params.count(n) > 0; }
Parameter Node::get_parameter(const std::string & n) const { auto it = i_->params.find(n); if (it == i_->params.end()) { if (i_->options.allow_undeclared_parameters()) return Parameter(n); throw exceptions::ParameterNotDeclaredException(n); } return Parameter(n, it->second.value); }
bool Node::get_parameter(const std::string & n, Parameter & out) const { auto it = i_->params.find(n); if (it == i_->params.end()) return false; out = Parameter(n, it->second.value); return true; }
std::vector<Parameter> Node::get_parameters(const std::vector<std::string> & names) const { std::vector<Parameter> v; for (auto & n : names) v.push_back(get_parameter(n)); return v; }
rcl_interfaces::msg::SetParametersResult Node::set_parameter(const Parameter & p)
{
  if (!i_->params.count(p.get_name()) && !i_->options.allow_undeclared_parameters()) throw exceptions::ParameterNotDeclaredException("parameter '" + p.get_name() + "' cannot be set because it was not declared");
  auto r = i_->set(p);
  if (r.successful) i_->tell("param", p.get_name(), i_->params[p.get_name()]);
  return r;
}
std::vector<rcl_interfaces::msg::SetParametersResult> Node::set_parameters(const std::vector<Parameter> & v) { std::vector<rcl_interfaces::msg::SetParametersResult> r; for (auto & p : v) r.push_back(set_parameter(p)); return r; }
Node::OnSetParametersCallbackHandle::SharedPtr Node::add_on_set_parameters_callback(OnSetParametersCallbackHandle::Fn f) { auto h = std::make_shared<OnSetParametersCallbackHandle>(); h->f = std::move(f); i_->hooks.push_back(h); return h; }
void Node::remove_on_set_parameters_callback(const OnSetParametersCallbackHandle * h) { std::erase_if(i_->hooks, [h](auto & w) { auto x = w.lock(); return !x || x.get() == h; }); }

size_t Node::count_publishers(const std::string & t) const { auto n = resolve(t); for (auto & x : graph().topics) if (x.name == n) return static_cast<size_t>(x.pubs); return 0; }
size_t Node::count_subscribers(const std::string & t) const { auto n = resolve(t); for (auto & x : graph().topics) if (x.name == n) return static_cast<size_t>(x.subs); return 0; }
std::vector<std::string> Node::get_node_names() const { return graph().nodes; }
std::map<std::string, std::vector<std::string>> Node::get_topic_names_and_types() const { std::map<std::string, std::vector<std::string>> m; for (auto & x : graph().topics) m[x.name] = x.types; return m; }

// ---- publishers, subscriptions, services, clients ----
static std::map<std::string, std::vector<SubscriptionBase *>> & near_by() { static std::map<std::string, std::vector<SubscriptionBase *>> m; return m; }
PublisherBase::PublisherBase(Node & n, const std::string & t, const char * type, const QoS & q) : topic_(n.resolve(t)), intra_(n.get_node_options().use_intra_process_comms())
{
  struct Dummy : n2r::Sink { void on(int, int, int, const uint8_t *, size_t) override {} };
  static Dummy d;
  id_ = n2r::add(&d);
  Json()("op", "pub")("n", n.id())("e", id_)("topic", topic_)("type", type)("intra", intra_).raw("qos", q.json()).send();
}
PublisherBase::~PublisherBase() { n2r::remove(id_); Json()("op", "drop")("e", id_).send(); }
size_t PublisherBase::get_subscription_count() const { for (auto & x : graph().topics) if (x.name == topic_) return static_cast<size_t>(x.subs); return 0; }
bool PublisherBase::share(const std::shared_ptr<const void> & m, const void * type) { bool any = false; for (auto * s : near_by()[topic_]) if (s->tag == type) { s->local(m); any = true; } if (any) n2r::poke(); return any; }

SubscriptionBase::SubscriptionBase(Node & n, const std::string & t, const char * type, const QoS & q, CallbackGroup::SharedPtr g, const void * tag) : Entity(std::move(g), 1), tag(tag), topic_(n.resolve(t)), intra_(n.get_node_options().use_intra_process_comms())
{
  if (intra_) near_by()[topic_].push_back(this);
  Json()("op", "sub")("n", n.id())("e", id)("topic", topic_)("type", type)("intra", intra_).raw("qos", q.json()).send();
}
SubscriptionBase::~SubscriptionBase() { if (intra_) std::erase(near_by()[topic_], this); Json()("op", "drop")("e", id).send(); }
size_t SubscriptionBase::get_publisher_count() const { for (auto & x : graph().topics) if (x.name == topic_) return static_cast<size_t>(x.pubs); return 0; }

ServiceBase::ServiceBase(Node & n, const std::string & s, const char * type, CallbackGroup::SharedPtr g) : Entity(std::move(g), 2), name_(n.resolve(s)) { Json()("op", "srv")("n", n.id())("e", id)("name", name_)("type", type).send(); }
ClientBase::ClientBase(Node & n, const std::string & s, const char * type, CallbackGroup::SharedPtr g) : Entity(std::move(g), 3), name_(n.resolve(s)) { graph(); Json()("op", "client")("n", n.id())("e", id)("name", name_)("type", type).send(); }
bool ClientBase::service_is_ready() const { return graph().services.count(name_) > 0; }
bool ClientBase::wait_ns(int64_t ns)
{
  int64_t end = ns < 0 ? INT64_MAX : n2r::now_ns() + ns;
  n2r::sleep_ms(0);
  while (!service_is_ready()) { if (!n2r::running() || n2r::now_ns() >= end) return false; n2r::wait_events(end); }
  return true;
}

}  // namespace rclcpp
