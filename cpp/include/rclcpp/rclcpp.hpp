// rclcpp for the lab: the programming interface of ROS 2, on top of the graph
// that the page simulates. What compiles here is meant to compile on a robot.
#pragma once
#include <algorithm>
#include <array>
#include <chrono>
#include <cinttypes>
#include <cmath>
#include <condition_variable>
#include <cstdio>
#include <functional>
#include <future>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <sstream>
#include <stdexcept>
#include <string>
#include <thread>
#include <type_traits>
#include <utility>
#include <variant>
#include <vector>

#include "builtin_interfaces/msg/duration.hpp"
#include "builtin_interfaces/msg/time.hpp"
#include "n2r/msg.hpp"
#include "n2r/rt.hpp"
#include "rclcpp/macros.hpp"
#include "rcl_interfaces/msg/parameter_descriptor.hpp"
#include "rcl_interfaces/msg/set_parameters_result.hpp"
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)

enum rcl_clock_type_t { RCL_CLOCK_UNINITIALIZED = 0, RCL_ROS_TIME = 1, RCL_SYSTEM_TIME = 2, RCL_STEADY_TIME = 3 };
enum rmw_qos_reliability_policy_t { RMW_QOS_POLICY_RELIABILITY_SYSTEM_DEFAULT, RMW_QOS_POLICY_RELIABILITY_RELIABLE, RMW_QOS_POLICY_RELIABILITY_BEST_EFFORT };
struct rmw_request_id_t { int64_t sequence_number = 0; };

namespace rclcpp
{
// ---- time ----
class Duration
{
public:
  Duration(int32_t seconds, uint32_t nanoseconds) : ns_(static_cast<int64_t>(seconds) * 1000000000 + nanoseconds) {}
  template<class R, class P> Duration(const std::chrono::duration<R, P> & d) : ns_(std::chrono::duration_cast<std::chrono::nanoseconds>(d).count()) {}  // NOLINT
  Duration(const builtin_interfaces::msg::Duration & m) : ns_(static_cast<int64_t>(m.sec) * 1000000000 + m.nanosec) {}  // NOLINT
  static Duration from_seconds(double s) { return Duration(std::chrono::nanoseconds(static_cast<int64_t>(s * 1e9))); }
  static Duration from_nanoseconds(int64_t n) { return Duration(std::chrono::nanoseconds(n)); }
  int64_t nanoseconds() const { return ns_; }
  double seconds() const { return static_cast<double>(ns_) * 1e-9; }
  template<class D> D to_chrono() const { return std::chrono::duration_cast<D>(std::chrono::nanoseconds(ns_)); }
  operator builtin_interfaces::msg::Duration() const { builtin_interfaces::msg::Duration m; int64_t s = ns_ >= 0 ? ns_ / 1000000000 : (ns_ - 999999999) / 1000000000; m.sec = static_cast<int32_t>(s); m.nanosec = static_cast<uint32_t>(ns_ - s * 1000000000); return m; }
  Duration operator+(const Duration & o) const { return from_nanoseconds(ns_ + o.ns_); }
  Duration operator-(const Duration & o) const { return from_nanoseconds(ns_ - o.ns_); }
  Duration operator*(double k) const { return from_nanoseconds(static_cast<int64_t>(static_cast<double>(ns_) * k)); }
  auto operator<=>(const Duration & o) const = default;

private:
  int64_t ns_;
};
class Time
{
public:
  Time(int32_t s, uint32_t ns, rcl_clock_type_t t = RCL_SYSTEM_TIME) : ns_(static_cast<int64_t>(s) * 1000000000 + ns), type_(t) {}
  explicit Time(int64_t ns = 0, rcl_clock_type_t t = RCL_SYSTEM_TIME) : ns_(ns), type_(t) {}
  Time(const builtin_interfaces::msg::Time & m, rcl_clock_type_t t = RCL_ROS_TIME) : ns_(static_cast<int64_t>(m.sec) * 1000000000 + m.nanosec), type_(t) {}  // NOLINT
  int64_t nanoseconds() const { return ns_; }
  double seconds() const { return static_cast<double>(ns_) * 1e-9; }
  rcl_clock_type_t get_clock_type() const { return type_; }
  operator builtin_interfaces::msg::Time() const { builtin_interfaces::msg::Time m; m.sec = static_cast<int32_t>(ns_ / 1000000000); m.nanosec = static_cast<uint32_t>(ns_ % 1000000000); return m; }
  Duration operator-(const Time & o) const { check(o, "can't subtract times with different time sources"); return Duration::from_nanoseconds(ns_ - o.ns_); }
  Time operator+(const Duration & d) const { return Time(ns_ + d.nanoseconds(), type_); }
  Time operator-(const Duration & d) const { return Time(ns_ - d.nanoseconds(), type_); }
  bool operator==(const Time & o) const { check(o); return ns_ == o.ns_; }
  bool operator<(const Time & o) const { check(o); return ns_ < o.ns_; }
  bool operator>(const Time & o) const { check(o); return ns_ > o.ns_; }
  bool operator<=(const Time & o) const { check(o); return ns_ <= o.ns_; }
  bool operator>=(const Time & o) const { check(o); return ns_ >= o.ns_; }

private:
  void check(const Time & o, const char * m = "can't compare times with different time sources") const { if (type_ != o.type_) throw std::runtime_error(m); }
  int64_t ns_;
  rcl_clock_type_t type_;
};
class Clock
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Clock)
  explicit Clock(rcl_clock_type_t t = RCL_SYSTEM_TIME) : type_(t) {}
  Time now() const { n2r::look_at_clock(); return Time(sim ? *sim : n2r::now_ns(), type_); }
  rcl_clock_type_t get_clock_type() const { return type_; }
  bool sleep_for(const Duration & d) { n2r::sleep_ms(d.seconds() * 1e3); return n2r::running(); }
  std::shared_ptr<int64_t> sim;  // set while use_sim_time is true

private:
  rcl_clock_type_t type_;
};

// ---- logging ----
class Logger
{
public:
  enum class Level { Unset = 0, Debug = 10, Info = 20, Warn = 30, Error = 40, Fatal = 50 };
  explicit Logger(std::string name, int node = 0) : name_(std::move(name)), node_(node) {}
  const char * get_name() const { return name_.c_str(); }
  Logger get_child(const std::string & s) const { return Logger(name_ + "." + s, node_); }
  void set_level(Level l) const;
  int node() const { return node_; }

private:
  std::string name_;
  int node_;
};
inline Logger get_logger(const std::string & name) { return Logger(name); }
}  // namespace rclcpp
namespace n2r
{
bool log_on(int level, const rclcpp::Logger & l);
void log_out(int level, const rclcpp::Logger & l, const std::string & text);
__attribute__((format(printf, 3, 4))) void logf(int level, const rclcpp::Logger & l, const char * format, ...);
bool log_due(int64_t & last, int64_t ms);
}
#define N2R_LOG(level, logger, ...) do { static_assert(std::is_same_v<std::remove_cvref_t<decltype(logger)>, rclcpp::Logger>, "First argument to logging macros must be an rclcpp::Logger"); if (::n2r::log_on(level, logger)) ::n2r::logf(level, logger, __VA_ARGS__); } while (0)
#define N2R_STREAM(level, logger, x) do { if (::n2r::log_on(level, logger)) { std::stringstream n2r_ss; n2r_ss << x; ::n2r::log_out(level, logger, n2r_ss.str()); } } while (0)
#define N2R_ONCE(level, logger, ...) do { static bool n2r_done = false; if (!n2r_done) { n2r_done = true; N2R_LOG(level, logger, __VA_ARGS__); } } while (0)
#define N2R_THROTTLE(level, logger, clock, ms, ...) do { static int64_t n2r_last = 0; (void) (clock); if (::n2r::log_due(n2r_last, ms)) N2R_LOG(level, logger, __VA_ARGS__); } while (0)
#define N2R_EXPR(level, logger, x, ...) do { if (x) N2R_LOG(level, logger, __VA_ARGS__); } while (0)
#define N2R_STREAM_THROTTLE(level, logger, clock, ms, x) do { static int64_t n2r_last = 0; (void) (clock); if (::n2r::log_due(n2r_last, ms)) N2R_STREAM(level, logger, x); } while (0)
#define RCLCPP_DEBUG(logger, ...) N2R_LOG(10, logger, __VA_ARGS__)
#define RCLCPP_INFO(logger, ...) N2R_LOG(20, logger, __VA_ARGS__)
#define RCLCPP_WARN(logger, ...) N2R_LOG(30, logger, __VA_ARGS__)
#define RCLCPP_ERROR(logger, ...) N2R_LOG(40, logger, __VA_ARGS__)
#define RCLCPP_FATAL(logger, ...) N2R_LOG(50, logger, __VA_ARGS__)
#define RCLCPP_DEBUG_STREAM(logger, x) N2R_STREAM(10, logger, x)
#define RCLCPP_INFO_STREAM(logger, x) N2R_STREAM(20, logger, x)
#define RCLCPP_WARN_STREAM(logger, x) N2R_STREAM(30, logger, x)
#define RCLCPP_ERROR_STREAM(logger, x) N2R_STREAM(40, logger, x)
#define RCLCPP_FATAL_STREAM(logger, x) N2R_STREAM(50, logger, x)
#define RCLCPP_DEBUG_ONCE(logger, ...) N2R_ONCE(10, logger, __VA_ARGS__)
#define RCLCPP_INFO_ONCE(logger, ...) N2R_ONCE(20, logger, __VA_ARGS__)
#define RCLCPP_WARN_ONCE(logger, ...) N2R_ONCE(30, logger, __VA_ARGS__)
#define RCLCPP_ERROR_ONCE(logger, ...) N2R_ONCE(40, logger, __VA_ARGS__)
#define RCLCPP_DEBUG_THROTTLE(logger, clock, ms, ...) N2R_THROTTLE(10, logger, clock, ms, __VA_ARGS__)
#define RCLCPP_INFO_THROTTLE(logger, clock, ms, ...) N2R_THROTTLE(20, logger, clock, ms, __VA_ARGS__)
#define RCLCPP_WARN_THROTTLE(logger, clock, ms, ...) N2R_THROTTLE(30, logger, clock, ms, __VA_ARGS__)
#define RCLCPP_ERROR_THROTTLE(logger, clock, ms, ...) N2R_THROTTLE(40, logger, clock, ms, __VA_ARGS__)
#define RCLCPP_INFO_EXPRESSION(logger, x, ...) N2R_EXPR(20, logger, x, __VA_ARGS__)
#define RCLCPP_WARN_EXPRESSION(logger, x, ...) N2R_EXPR(30, logger, x, __VA_ARGS__)
#define RCLCPP_INFO_STREAM_THROTTLE(logger, clock, ms, x) N2R_STREAM_THROTTLE(20, logger, clock, ms, x)
#define RCLCPP_WARN_STREAM_THROTTLE(logger, clock, ms, x) N2R_STREAM_THROTTLE(30, logger, clock, ms, x)

namespace rclcpp
{
// ---- quality of service ----
enum class ReliabilityPolicy { Reliable, BestEffort, SystemDefault, BestAvailable, Unknown };
enum class DurabilityPolicy { Volatile, TransientLocal, SystemDefault, BestAvailable, Unknown };
enum class HistoryPolicy { KeepLast, KeepAll, SystemDefault, Unknown };
struct KeepLast { explicit KeepLast(size_t d) : depth(d) {} size_t depth; };
struct KeepAll {};
class QoS
{
public:
  QoS(size_t depth) : depth_(depth) {}  // NOLINT
  QoS(KeepLast k) : depth_(k.depth) {}  // NOLINT
  QoS(KeepAll) : all_(true) {}  // NOLINT
  QoS & keep_last(size_t d) { depth_ = d; all_ = false; return *this; }
  QoS & keep_all() { all_ = true; return *this; }
  QoS & reliable() { rel_ = ReliabilityPolicy::Reliable; return *this; }
  QoS & best_effort() { rel_ = ReliabilityPolicy::BestEffort; return *this; }
  QoS & reliability(ReliabilityPolicy p) { rel_ = p; return *this; }
  QoS & transient_local() { dur_ = DurabilityPolicy::TransientLocal; return *this; }
  QoS & durability_volatile() { dur_ = DurabilityPolicy::Volatile; return *this; }
  QoS & durability(DurabilityPolicy p) { dur_ = p; return *this; }
  QoS & deadline(const Duration & d) { deadline_ = d.seconds() * 1e3; return *this; }
  QoS & lifespan(const Duration & d) { lifespan_ = d.seconds() * 1e3; return *this; }
  size_t depth() const { return depth_; }
  ReliabilityPolicy reliability() const { return rel_; }
  DurabilityPolicy durability() const { return dur_; }
  std::string json() const;

private:
  size_t depth_ = 10;
  bool all_ = false;
  ReliabilityPolicy rel_ = ReliabilityPolicy::Reliable;
  DurabilityPolicy dur_ = DurabilityPolicy::Volatile;
  double deadline_ = 0, lifespan_ = 0;
};
class SensorDataQoS : public QoS { public: SensorDataQoS() : QoS(5) { best_effort(); } };
class SystemDefaultsQoS : public QoS { public: SystemDefaultsQoS() : QoS(10) {} };
class ServicesQoS : public QoS { public: ServicesQoS() : QoS(10) {} };
class ParametersQoS : public QoS { public: ParametersQoS() : QoS(1000) {} };

// ---- parameters ----
enum ParameterType : uint8_t { PARAMETER_NOT_SET, PARAMETER_BOOL, PARAMETER_INTEGER, PARAMETER_DOUBLE, PARAMETER_STRING, PARAMETER_BYTE_ARRAY, PARAMETER_BOOL_ARRAY, PARAMETER_INTEGER_ARRAY, PARAMETER_DOUBLE_ARRAY, PARAMETER_STRING_ARRAY };
std::string to_string(ParameterType t);
namespace exceptions
{
struct InvalidParameterTypeException : std::runtime_error { InvalidParameterTypeException(const std::string & n, const std::string & m) : std::runtime_error("parameter '" + n + "' has invalid type: " + m) {} };
struct ParameterNotDeclaredException : std::runtime_error { using std::runtime_error::runtime_error; };
struct ParameterAlreadyDeclaredException : std::runtime_error { using std::runtime_error::runtime_error; };
struct InvalidParameterValueException : std::runtime_error { using std::runtime_error::runtime_error; };
struct RCLError : std::runtime_error { using std::runtime_error::runtime_error; };
struct InvalidNodeNameError : std::runtime_error { using std::runtime_error::runtime_error; };
}
struct ParameterTypeException : std::runtime_error { ParameterTypeException(ParameterType want, ParameterType got) : std::runtime_error("expected [" + to_string(want) + "] got [" + to_string(got) + "]") {} };
class ParameterValue
{
public:
  using V = std::variant<std::monostate, bool, int64_t, double, std::string, std::vector<uint8_t>, std::vector<bool>, std::vector<int64_t>, std::vector<double>, std::vector<std::string>>;
  ParameterValue() = default;
  template<class T> explicit ParameterValue(const T & v)
  {
    if constexpr (std::is_same_v<T, bool>) v_ = v;
    else if constexpr (std::is_integral_v<T>) v_ = static_cast<int64_t>(v);
    else if constexpr (std::is_floating_point_v<T>) v_ = static_cast<double>(v);
    else if constexpr (std::is_convertible_v<T, std::string>) v_ = std::string(v);
    else if constexpr (std::is_same_v<T, std::vector<int>>) v_ = std::vector<int64_t>(v.begin(), v.end());
    else if constexpr (std::is_same_v<T, std::vector<float>>) v_ = std::vector<double>(v.begin(), v.end());
    else v_ = v;
  }
  ParameterType get_type() const { return static_cast<ParameterType>(v_.index()); }
  template<class T> T get() const
  {
    if constexpr (std::is_same_v<T, bool>) return as<bool>(PARAMETER_BOOL);
    else if constexpr (std::is_integral_v<T>) return static_cast<T>(as<int64_t>(PARAMETER_INTEGER));
    else if constexpr (std::is_floating_point_v<T>) return static_cast<T>(as<double>(PARAMETER_DOUBLE));
    else if constexpr (std::is_same_v<T, std::vector<int>>) { auto & x = as<std::vector<int64_t>>(PARAMETER_INTEGER_ARRAY); return T(x.begin(), x.end()); }
    else if constexpr (std::is_same_v<T, std::vector<float>>) { auto & x = as<std::vector<double>>(PARAMETER_DOUBLE_ARRAY); return T(x.begin(), x.end()); }
    else return as<T>(static_cast<ParameterType>(V(T{}).index()));
  }
  const V & raw() const { return v_; }
  bool operator==(const ParameterValue & o) const { return v_ == o.v_; }

private:
  template<class T> const T & as(ParameterType want) const { if (auto * p = std::get_if<T>(&v_)) return *p; throw ParameterTypeException(want, get_type()); }
  V v_;
};
class Parameter
{
public:
  Parameter() = default;
  explicit Parameter(std::string n) : name_(std::move(n)) {}
  template<class T> Parameter(std::string n, const T & v) : name_(std::move(n)), value_(make(v)) {}
  const std::string & get_name() const { return name_; }
  ParameterType get_type() const { return value_.get_type(); }
  std::string get_type_name() const { return to_string(get_type()); }
  const ParameterValue & get_parameter_value() const { return value_; }
  template<class T> T get_value() const { try { return value_.template get<T>(); } catch (const ParameterTypeException & e) { throw exceptions::InvalidParameterTypeException(name_, e.what()); } }
  bool as_bool() const { return get_value<bool>(); }
  int64_t as_int() const { return get_value<int64_t>(); }
  double as_double() const { return get_value<double>(); }
  std::string as_string() const { return get_value<std::string>(); }
  std::vector<bool> as_bool_array() const { return get_value<std::vector<bool>>(); }
  std::vector<int64_t> as_integer_array() const { return get_value<std::vector<int64_t>>(); }
  std::vector<double> as_double_array() const { return get_value<std::vector<double>>(); }
  std::vector<std::string> as_string_array() const { return get_value<std::vector<std::string>>(); }
  std::string value_to_string() const;

private:
  template<class T> static ParameterValue make(const T & v) { if constexpr (std::is_same_v<T, ParameterValue>) return v; else return ParameterValue(v); }
  std::string name_;
  ParameterValue value_;
};

// ---- things that can be ready to run ----
enum class CallbackGroupType { MutuallyExclusive, Reentrant };
class CallbackGroup
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(CallbackGroup)
  explicit CallbackGroup(CallbackGroupType t) : type_(t) {}
  CallbackGroupType type() const { return type_; }
  bool free() const { return type_ == CallbackGroupType::Reentrant || !busy; }
  bool busy = false;

private:
  CallbackGroupType type_;
};
struct MessageInfo { int64_t source_timestamp = 0; };
class Node;
// One timer, subscription, service or client, as the executor sees it.
class Entity : public n2r::Sink
{
public:
  Entity(CallbackGroup::SharedPtr g, int order) : group(std::move(g)), order(order), id(n2r::add(this)) {}
  ~Entity() override { n2r::remove(id); }
  void on(int, int, int, const uint8_t *, size_t) override {}
  virtual bool ready() { return false; }
  virtual std::function<void()> take() { return {}; }
  virtual int64_t due() { return INT64_MAX; }
  CallbackGroup::SharedPtr group;
  int order;
  int id;
};
// Waiting work of an entity, oldest first; more than `depth` drops the oldest.
class Queue
{
public:
  explicit Queue(size_t depth = 1000);
  ~Queue();
  void push(std::function<void()> f);
  std::function<void()> pop();
  bool empty() const;

private:
  struct Impl;
  std::unique_ptr<Impl> i_;
};

class TimerBase : public Entity
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(TimerBase)
  TimerBase(std::chrono::nanoseconds p, std::function<void(TimerBase &)> f, CallbackGroup::SharedPtr g, std::shared_ptr<Clock> c = nullptr);
  void cancel() { off_ = true; }
  bool is_canceled() const { return off_; }
  void reset() { off_ = false; next_ = clock_ns() + period_; n2r::poke(); }
  std::chrono::nanoseconds time_until_trigger() const { return std::chrono::nanoseconds(off_ ? INT64_MAX : next_ - clock_ns()); }
  bool ready() override { return !off_ && clock_ns() + 500 >= next_; }
  std::function<void()> take() override;
  int64_t due() override;

private:
  int64_t clock_ns() const { return clock_ && clock_->sim ? *clock_->sim : n2r::now_ns(); }
  int64_t period_, next_;
  std::function<void(TimerBase &)> f_;
  std::shared_ptr<Clock> clock_;
  bool off_ = false;
};

struct PublisherOptions { CallbackGroup::SharedPtr callback_group; };
struct SubscriptionOptions { CallbackGroup::SharedPtr callback_group; bool ignore_local_publications = false; };

class PublisherBase
{
public:
  PublisherBase(Node & node, const std::string & topic, const char * type, const QoS & qos);
  virtual ~PublisherBase();
  const char * get_topic_name() const { return topic_.c_str(); }
  size_t get_subscription_count() const;
  virtual bool is_activated() const { return true; }
  int id() const { return id_; }

protected:
  bool share(const std::shared_ptr<const void> & m, const void * type);  // hands it to subscriptions in this program
  bool intra() const { return intra_; }
  void out(const std::vector<uint8_t> & b) { n2r::charge(4 + static_cast<double>(b.size()) / 4000.0); n2r_send(n2r::PUBLISH, id_, 0, b.data(), b.size()); }
  std::string topic_;
  int id_;
  bool intra_;
};
template<class T> const void * type_tag() { static const char c = 0; return &c; }

template<class T, class A = std::allocator<void>> class Publisher : public PublisherBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Publisher<T, A>)
  using MessageUniquePtr = std::unique_ptr<T>;
  Publisher(Node & n, const std::string & topic, const QoS & q) : PublisherBase(n, topic, T::_type, q) {}
  virtual void publish(const T & m) { if (intra()) share(std::make_shared<const T>(m), type_tag<T>()); out(n2r::pack(m)); }
  virtual void publish(std::unique_ptr<T> m)
  {
    if (!m) throw std::runtime_error("cannot publish msg which is a null pointer");
    auto b = n2r::pack(*m);
    if (intra()) share(std::shared_ptr<const T>(std::move(m)), type_tag<T>());
    out(b);
  }
};

class SubscriptionBase : public Entity
{
public:
  RCLCPP_SHARED_PTR_DEFINITIONS(SubscriptionBase)
  SubscriptionBase(Node & node, const std::string & topic, const char * type, const QoS & qos, CallbackGroup::SharedPtr g, const void * tag);
  ~SubscriptionBase() override;
  const char * get_topic_name() const { return topic_.c_str(); }
  size_t get_publisher_count() const;
  virtual void local(const std::shared_ptr<const void> & m) = 0;
  const void * tag;

protected:
  std::string topic_;
  bool intra_;
};
template<class T> class Subscription : public SubscriptionBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Subscription<T>)
  template<class F> Subscription(Node & n, const std::string & topic, const QoS & q, F f, CallbackGroup::SharedPtr g) : SubscriptionBase(n, topic, T::_type, q, std::move(g), type_tag<T>()), work_(q.depth()), call_(wrap(std::move(f))) {}
  void on(int, int, int, const uint8_t * p, size_t n) override
  {
    auto m = std::make_shared<T>();
    n2r::unpack(p, n, *m);
    n2r::charge(4 + static_cast<double>(n) / 4000.0);
    work_.push([this, m] { call_(m); });
  }
  void local(const std::shared_ptr<const void> & m) override { work_.push([this, m] { call_(std::const_pointer_cast<T>(std::static_pointer_cast<const T>(m))); }); }
  bool ready() override { return !work_.empty(); }
  std::function<void()> take() override { return work_.pop(); }

private:
  template<class F> [[deprecated("use 'void(std::shared_ptr<const MessageT>)' instead")]] static std::function<void(std::shared_ptr<T>)> old(F f) { return [f](std::shared_ptr<T> m) mutable { f(m); }; }
  template<class F> static std::function<void(std::shared_ptr<T>)> wrap(F f)
  {
    if constexpr (std::is_invocable_v<F &, std::shared_ptr<const T>>) return [f](std::shared_ptr<T> m) mutable { f(std::shared_ptr<const T>(m)); };
    else if constexpr (std::is_invocable_v<F &, const T &>) return [f](std::shared_ptr<T> m) mutable { f(static_cast<const T &>(*m)); };
    else if constexpr (std::is_invocable_v<F &, std::shared_ptr<T>>) return old(f);
    else if constexpr (std::is_invocable_v<F &, std::unique_ptr<T>>) return [f = std::make_shared<F>(std::move(f))](std::shared_ptr<T> m) { (*f)(std::make_unique<T>(*m)); };
    else if constexpr (std::is_invocable_v<F &, const T &, const MessageInfo &>) return [f](std::shared_ptr<T> m) mutable { f(static_cast<const T &>(*m), MessageInfo{n2r::now_ns()}); };
    else if constexpr (std::is_invocable_v<F &, std::shared_ptr<const T>, const MessageInfo &>) return [f](std::shared_ptr<T> m) mutable { f(std::shared_ptr<const T>(m), MessageInfo{n2r::now_ns()}); };
    else static_assert(sizeof(F) == 0, "The callback does not accept this type of message. It must take const T &, T::ConstSharedPtr, T::SharedPtr or T::UniquePtr");
  }
  Queue work_;
  std::function<void(std::shared_ptr<T>)> call_;
};

class ServiceBase : public Entity { public: using SharedPtr = std::shared_ptr<ServiceBase>; ServiceBase(Node & n, const std::string & name, const char * type, CallbackGroup::SharedPtr g); const char * get_service_name() const { return name_.c_str(); } protected: std::string name_; Queue work_; public: bool ready() override { return !work_.empty(); } std::function<void()> take() override { return work_.pop(); } };
template<class S> class Service : public ServiceBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Service<S>)
  using Req = std::shared_ptr<typename S::Request>;
  using Res = std::shared_ptr<typename S::Response>;
  template<class F> Service(Node & n, const std::string & name, F f, CallbackGroup::SharedPtr g) : ServiceBase(n, name, S::_type, std::move(g)), call_(wrap(std::move(f))) {}
  void on(int, int rid, int, const uint8_t * p, size_t n) override
  {
    auto q = std::make_shared<typename S::Request>();
    n2r::unpack(p, n, *q);
    work_.push([this, q, rid] { auto r = std::make_shared<typename S::Response>(); call_(q, r); auto b = n2r::pack(*r); n2r::charge(6); n2r_send(n2r::RESPONSE, id, rid, b.data(), b.size()); });
  }

private:
  template<class F> static std::function<void(Req, Res)> wrap(F f)
  {
    if constexpr (std::is_invocable_v<F &, Req, Res>) return [f](Req a, Res b) mutable { f(a, b); };
    else if constexpr (std::is_invocable_v<F &, std::shared_ptr<rmw_request_id_t>, Req, Res>) return [f](Req a, Res b) mutable { f(std::make_shared<rmw_request_id_t>(), a, b); };
    else static_assert(sizeof(F) == 0, "The callback of a service must take a shared_ptr to the Request and a shared_ptr to the Response");
  }
  std::function<void(Req, Res)> call_;
};

class ClientBase : public Entity
{
public:
  RCLCPP_SHARED_PTR_DEFINITIONS(ClientBase)
  ClientBase(Node & n, const std::string & name, const char * type, CallbackGroup::SharedPtr g);
  const char * get_service_name() const { return name_.c_str(); }
  bool service_is_ready() const;
  template<class R = int64_t, class P = std::milli> bool wait_for_service(std::chrono::duration<R, P> t = std::chrono::duration<R, P>(-1)) { return wait_ns(std::chrono::duration_cast<std::chrono::nanoseconds>(t).count()); }
  bool ready() override { return !work_.empty(); }
  std::function<void()> take() override { return work_.pop(); }

protected:
  bool wait_ns(int64_t ns);
  std::string name_;
  Queue work_;
};
template<class S> class Client : public ClientBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Client<S>)
  using Request = typename S::Request;
  using Response = typename S::Response;
  using SharedRequest = std::shared_ptr<Request>;
  using SharedResponse = std::shared_ptr<Response>;
  using SharedFuture = std::shared_future<SharedResponse>;
  struct FutureAndRequestId
  {
    std::future<SharedResponse> future;
    int64_t request_id;
    operator std::future<SharedResponse> &() { return future; }
    SharedResponse get() { return future.get(); }
    bool valid() const { return future.valid(); }
    void wait() const { future.wait(); }
    template<class R, class P> std::future_status wait_for(const std::chrono::duration<R, P> & d) const { return future.wait_for(d); }
    std::shared_future<SharedResponse> share() { return future.share(); }
  };
  struct SharedFutureAndRequestId { SharedFuture future; int64_t request_id; operator SharedFuture() const { return future; } SharedResponse get() const { return future.get(); } bool valid() const { return future.valid(); } template<class R, class P> std::future_status wait_for(const std::chrono::duration<R, P> & d) const { return future.wait_for(d); } };
  Client(Node & n, const std::string & name, CallbackGroup::SharedPtr g) : ClientBase(n, name, S::_type, std::move(g)) {}
  FutureAndRequestId async_send_request(SharedRequest q) { auto p = std::make_shared<std::promise<SharedResponse>>(); auto f = p->get_future(); int i = out(*q); open_[i] = [p](SharedResponse r) { p->set_value(r); }; return {std::move(f), i}; }
  template<class F> SharedFutureAndRequestId async_send_request(SharedRequest q, F done)
  {
    auto p = std::make_shared<std::promise<SharedResponse>>(); SharedFuture f = p->get_future().share(); int i = out(*q);
    open_[i] = [p, f, done](SharedResponse r) mutable { p->set_value(r); done(f); };
    return {f, i};
  }
  bool remove_pending_request(int64_t i) { return open_.erase(static_cast<int>(i)) > 0; }
  void on(int, int rid, int, const uint8_t * p, size_t n) override
  {
    auto r = std::make_shared<Response>();
    n2r::unpack(p, n, *r);
    work_.push([this, r, rid] { auto it = open_.find(rid); if (it == open_.end()) return; auto f = std::move(it->second); open_.erase(it); f(r); });
  }

private:
  int out(const Request & q) { static int next = 0; auto b = n2r::pack(q); n2r::charge(6); n2r_send(n2r::REQUEST, id, ++next, b.data(), b.size()); return next; }
  std::map<int, std::function<void(SharedResponse)>> open_;
};

// ---- the node ----
class NodeOptions
{
public:
  NodeOptions & use_intra_process_comms(bool v) { intra_ = v; return *this; }
  bool use_intra_process_comms() const { return intra_; }
  NodeOptions & allow_undeclared_parameters(bool v) { undeclared_ = v; return *this; }
  bool allow_undeclared_parameters() const { return undeclared_; }
  NodeOptions & automatically_declare_parameters_from_overrides(bool v) { automatic_ = v; return *this; }
  bool automatically_declare_parameters_from_overrides() const { return automatic_; }
  NodeOptions & parameter_overrides(std::vector<Parameter> v) { overrides_ = std::move(v); return *this; }
  NodeOptions & append_parameter_override(const std::string & n, const auto & v) { overrides_.emplace_back(n, v); return *this; }
  const std::vector<Parameter> & parameter_overrides() const { return overrides_; }
  NodeOptions & arguments(const std::vector<std::string> &) { return *this; }

private:
  bool intra_ = false, undeclared_ = false, automatic_ = false;
  std::vector<Parameter> overrides_;
};
namespace node_interfaces
{
struct OnSetParametersCallbackHandle { using SharedPtr = std::shared_ptr<OnSetParametersCallbackHandle>; using Fn = std::function<rcl_interfaces::msg::SetParametersResult(const std::vector<Parameter> &)>; Fn f; };
class NodeBaseInterface;
}
class Node : public std::enable_shared_from_this<Node>
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Node)
  using OnSetParametersCallbackHandle = node_interfaces::OnSetParametersCallbackHandle;
  explicit Node(const std::string & name, const NodeOptions & o = NodeOptions()) : Node(name, "", o) {}
  Node(const std::string & name, const std::string & ns, const NodeOptions & o = NodeOptions());
  virtual ~Node();
  Node(const Node &) = delete;
  Node & operator=(const Node &) = delete;

  const char * get_name() const;
  const char * get_namespace() const;
  const char * get_fully_qualified_name() const;
  Logger get_logger() const;
  Clock::SharedPtr get_clock() const;
  Time now() const { return get_clock()->now(); }

  CallbackGroup::SharedPtr create_callback_group(CallbackGroupType t, bool = true);
  template<class T, class O = PublisherOptions> std::shared_ptr<Publisher<T>> create_publisher(const std::string & topic, const QoS & q, const O & = O()) { return std::make_shared<Publisher<T>>(*this, topic, q); }
  template<class T, class F> std::shared_ptr<Subscription<T>> create_subscription(const std::string & topic, const QoS & q, F && f, const SubscriptionOptions & o = SubscriptionOptions())
  {
    auto s = std::make_shared<Subscription<T>>(*this, topic, q, std::decay_t<F>(std::forward<F>(f)), pick(o.callback_group));
    attach(s);
    return s;
  }
  template<class R, class P, class F> TimerBase::SharedPtr create_wall_timer(std::chrono::duration<R, P> t, F f, CallbackGroup::SharedPtr g = nullptr) { return timer(std::chrono::duration_cast<std::chrono::nanoseconds>(t), call(std::move(f)), std::move(g), false); }
  template<class R, class P, class F> TimerBase::SharedPtr create_timer(std::chrono::duration<R, P> t, F f, CallbackGroup::SharedPtr g = nullptr) { return timer(std::chrono::duration_cast<std::chrono::nanoseconds>(t), call(std::move(f)), std::move(g), true); }
  template<class S, class F> std::shared_ptr<Service<S>> create_service(const std::string & name, F && f, const QoS & = ServicesQoS(), CallbackGroup::SharedPtr g = nullptr) { auto s = std::make_shared<Service<S>>(*this, name, std::decay_t<F>(std::forward<F>(f)), pick(g)); attach(s); return s; }
  template<class S> std::shared_ptr<Client<S>> create_client(const std::string & name, const QoS & = ServicesQoS(), CallbackGroup::SharedPtr g = nullptr) { auto c = std::make_shared<Client<S>>(*this, name, pick(g)); attach(c); return c; }

  template<class T> auto declare_parameter(const std::string & n, const T & v, const rcl_interfaces::msg::ParameterDescriptor & d = {}, bool ignore = false)
  {
    using U = std::conditional_t<std::is_convertible_v<T, std::string> && !std::is_same_v<T, std::string>, std::string, T>;
    if constexpr (std::is_same_v<T, ParameterValue>) return declare(n, v, d, ignore);
    else return Parameter(n, declare(n, ParameterValue(static_cast<const U &>(U(v))), d, ignore)).template get_value<U>();
  }
  template<class T> T declare_parameter(const std::string & n) { return Parameter(n, declare(n, ParameterValue(), {}, false, ParameterValue(T{}).get_type())).template get_value<T>(); }
  bool has_parameter(const std::string & n) const;
  Parameter get_parameter(const std::string & n) const;
  bool get_parameter(const std::string & n, Parameter & out) const;
  template<class T> bool get_parameter(const std::string & n, T & out) const { Parameter p; if (!get_parameter(n, p)) return false; out = p.template get_value<T>(); return true; }
  template<class T> bool get_parameter_or(const std::string & n, T & out, const T & other) const { if (get_parameter(n, out)) return true; out = other; return false; }
  std::vector<Parameter> get_parameters(const std::vector<std::string> & names) const;
  rcl_interfaces::msg::SetParametersResult set_parameter(const Parameter & p);
  std::vector<rcl_interfaces::msg::SetParametersResult> set_parameters(const std::vector<Parameter> & v);
  OnSetParametersCallbackHandle::SharedPtr add_on_set_parameters_callback(OnSetParametersCallbackHandle::Fn f);
  void remove_on_set_parameters_callback(const OnSetParametersCallbackHandle * h);

  size_t count_publishers(const std::string & topic) const;
  size_t count_subscribers(const std::string & topic) const;
  std::vector<std::string> get_node_names() const;
  std::map<std::string, std::vector<std::string>> get_topic_names_and_types() const;
  const NodeOptions & get_node_options() const;
  Node::SharedPtr get_node_base_interface() { return shared_from_this(); }

  // Used by the other classes of the lab.
  struct Impl;
  Impl & impl() { return *i_; }
  const Impl & impl() const { return *i_; }
  void attach(const std::shared_ptr<Entity> & e);
  CallbackGroup::SharedPtr pick(const CallbackGroup::SharedPtr & g) const;
  std::string resolve(const std::string & name) const;
  int id() const;

private:
  template<class F> static std::function<void(TimerBase &)> call(F f) { if constexpr (std::is_invocable_v<F &>) return [f](TimerBase &) mutable { f(); }; else return [f](TimerBase & t) mutable { f(t); }; }
  TimerBase::SharedPtr timer(std::chrono::nanoseconds t, std::function<void(TimerBase &)> f, CallbackGroup::SharedPtr g, bool ros);
  ParameterValue declare(const std::string & n, const ParameterValue & v, const rcl_interfaces::msg::ParameterDescriptor & d, bool ignore, ParameterType want = PARAMETER_NOT_SET);
  std::unique_ptr<Impl> i_;
};

// ---- running nodes ----
enum class FutureReturnCode { SUCCESS, INTERRUPTED, TIMEOUT };
class Executor
{
public:
  RCLCPP_SHARED_PTR_DEFINITIONS(Executor)
  Executor() = default;
  virtual ~Executor() = default;
  void add_node(const Node::SharedPtr & n, bool = true) { nodes_.push_back(n); n2r::poke(); }
  void add_callback_group(const CallbackGroup::SharedPtr &, const Node::SharedPtr & n, bool = true) { add_node(n); }
  void remove_node(const Node::SharedPtr & n, bool = true);
  virtual void spin() = 0;
  void spin_some(std::chrono::nanoseconds max = std::chrono::nanoseconds(0));
  void spin_all(std::chrono::nanoseconds max) { spin_some(max); }
  void spin_once(std::chrono::nanoseconds timeout = std::chrono::nanoseconds(-1));
  void spin_node_some(const Node::SharedPtr & n) { add_node(n); spin_some(); remove_node(n); }
  void cancel() { stop_ = true; n2r::poke(); }
  bool is_spinning() const { return spinning_; }
  template<class Fut> FutureReturnCode spin_until_future_complete(const Fut & f, std::chrono::nanoseconds timeout = std::chrono::nanoseconds(-1))
  {
    int64_t end = timeout.count() < 0 ? INT64_MAX : n2r::now_ns() + timeout.count();
    for (;;) {
      if (f.wait_for(std::chrono::seconds(0)) == std::future_status::ready) return FutureReturnCode::SUCCESS;
      if (!n2r::running()) return FutureReturnCode::INTERRUPTED;
      if (n2r::now_ns() >= end) return FutureReturnCode::TIMEOUT;
      one(end);
    }
  }

protected:
  bool one(int64_t until);  // runs one callback, or waits; false when there was nothing to do
  void run();               // what each thread of the executor does
  std::vector<std::weak_ptr<Node>> nodes_;
  bool stop_ = false, spinning_ = false;
};
struct ExecutorOptions {};
namespace executors
{
class SingleThreadedExecutor : public Executor { public: RCLCPP_SMART_PTR_DEFINITIONS(SingleThreadedExecutor) explicit SingleThreadedExecutor(const ExecutorOptions & = ExecutorOptions()) {} void spin() override; };
class MultiThreadedExecutor : public Executor { public: RCLCPP_SMART_PTR_DEFINITIONS(MultiThreadedExecutor) explicit MultiThreadedExecutor(const ExecutorOptions & = ExecutorOptions(), size_t number_of_threads = 0, bool = false, std::chrono::nanoseconds = std::chrono::nanoseconds(-1)) : n_(number_of_threads ? number_of_threads : 4) {} void spin() override; size_t get_number_of_threads() const { return n_; } private: size_t n_; };
class EventsCBGExecutor : public MultiThreadedExecutor { public: using MultiThreadedExecutor::MultiThreadedExecutor; };
}
namespace experimental::executors { class EventsExecutor : public rclcpp::executors::SingleThreadedExecutor {}; }

void init(int argc, char const * const * argv);
inline void init(int argc, char ** argv) { init(argc, const_cast<char const * const *>(argv)); }
bool ok();
bool shutdown();
void spin(const Node::SharedPtr & n);
void spin(Executor & e);
[[deprecated("use SingleThreadedExecutor::spin_some instead")]] void spin_some(const Node::SharedPtr & n);
template<class N, class Fut> FutureReturnCode spin_until_future_complete(const N & n, const Fut & f, std::chrono::nanoseconds timeout = std::chrono::nanoseconds(-1)) { executors::SingleThreadedExecutor e; e.add_node(n->shared_from_this()); return e.spin_until_future_complete(f, timeout); }
template<class N, class Fut, class R, class P> FutureReturnCode spin_until_future_complete(const N & n, const Fut & f, std::chrono::duration<R, P> t) { return spin_until_future_complete(n, f, std::chrono::duration_cast<std::chrono::nanoseconds>(t)); }
template<class R, class P> bool sleep_for(const std::chrono::duration<R, P> & d) { n2r::sleep_ms(std::chrono::duration<double, std::milli>(d).count()); return ok(); }

class Rate
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Rate)
  explicit Rate(double hz) : period_(static_cast<int64_t>(1e9 / hz)), last_(n2r::now_ns()) {}
  template<class R, class P> explicit Rate(std::chrono::duration<R, P> d) : period_(std::chrono::duration_cast<std::chrono::nanoseconds>(d).count()), last_(n2r::now_ns()) {}
  bool sleep();
  void reset() { last_ = n2r::now_ns(); }

private:
  int64_t period_, last_;
};
using WallRate = Rate;
}  // namespace rclcpp
#pragma clang attribute pop
