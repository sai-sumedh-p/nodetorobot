// Actions: long jobs with a goal, feedback and a result.
#pragma once
#include "action_msgs/msg/goal_info.hpp"
#include "action_msgs/srv/cancel_goal.hpp"
#include "rclcpp/rclcpp.hpp"
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)

namespace rclcpp_action
{
using GoalUUID = std::array<uint8_t, 16>;
std::string to_string(const GoalUUID & id);
enum class GoalResponse : int8_t { REJECT = 1, ACCEPT_AND_EXECUTE = 2, ACCEPT_AND_DEFER = 3 };
enum class CancelResponse : int8_t { REJECT = 1, ACCEPT = 2 };
enum class ResultCode : int8_t { UNKNOWN = 0, SUCCEEDED = 4, CANCELED = 5, ABORTED = 6 };
GoalUUID uuid_of(int gid);
bool action_ready(const std::string & name);

template<class A> class ServerGoalHandle
{
public:
  ServerGoalHandle(int e, int gid, std::shared_ptr<const typename A::Goal> g) : e_(e), gid_(gid), goal_(std::move(g)) {}
  const std::shared_ptr<const typename A::Goal> get_goal() const { return goal_; }
  const GoalUUID & get_goal_id() const { return id_; }
  bool is_canceling() const { return canceling && !over_; }
  bool is_active() const { return !over_; }
  bool is_executing() const { return !over_ && !canceling; }
  void execute() {}
  void publish_feedback(std::shared_ptr<typename A::Feedback> f) { if (over_) return; auto b = n2r::pack(*f); n2r::charge(6); n2r_send(n2r::SEND_FEEDBACK, e_, gid_, b.data(), b.size()); }
  void succeed(std::shared_ptr<typename A::Result> r) { finish(4, *r); }
  void abort(std::shared_ptr<typename A::Result> r) { finish(6, *r); }
  void canceled(std::shared_ptr<typename A::Result> r) { if (!canceling) throw std::runtime_error("goal_handle attempted invalid transition from state EXECUTING with event CANCELED"); finish(5, *r); }
  bool canceling = false;

private:
  void finish(int status, const typename A::Result & r) { if (over_) throw std::runtime_error("goal_handle attempted invalid transition: the goal has already ended"); over_ = true; auto b = n2r::pack(r); n2r_send(n2r::SEND_RESULT + 10 * status, e_, gid_, b.data(), b.size()); }
  int e_, gid_;
  std::shared_ptr<const typename A::Goal> goal_;
  GoalUUID id_ = uuid_of(gid_);
  bool over_ = false;
};

class ServerBase : public rclcpp::Entity
{
public:
  using SharedPtr = std::shared_ptr<ServerBase>;
  ServerBase(rclcpp::Node & n, const std::string & name, const char * type, rclcpp::CallbackGroup::SharedPtr g);
  bool ready() override { return !work_.empty(); }
  std::function<void()> take() override { return work_.pop(); }

protected:
  static void answer(const char * op, int gid, bool ok);
  rclcpp::Queue work_;
};
template<class A> class Server : public ServerBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Server<A>)
  using Handle = std::shared_ptr<ServerGoalHandle<A>>;
  using GoalFn = std::function<GoalResponse(const GoalUUID &, std::shared_ptr<const typename A::Goal>)>;
  using CancelFn = std::function<CancelResponse(const Handle)>;
  using AcceptedFn = std::function<void(const Handle)>;
  Server(rclcpp::Node & n, const std::string & name, GoalFn g, CancelFn c, AcceptedFn a, rclcpp::CallbackGroup::SharedPtr gr) : ServerBase(n, name, A::_type, std::move(gr)), goal_(std::move(g)), cancel_(std::move(c)), accepted_(std::move(a)) {}
  void on(int kind, int gid, int, const uint8_t * p, size_t n) override
  {
    if (kind == n2r::GOAL) {
      auto g = std::make_shared<typename A::Goal>();
      n2r::unpack(p, n, *g);
      work_.push([this, gid, g] {
        bool ok = goal_(uuid_of(gid), g) != GoalResponse::REJECT;
        answer("goal_res", gid, ok);
        if (!ok) return;
        auto h = std::make_shared<ServerGoalHandle<A>>(id, gid, g);
        open_[gid] = h;
        accepted_(h);
      });
    } else if (kind == n2r::CANCEL) {
      work_.push([this, gid] { auto h = open_[gid].lock(); bool ok = h && h->is_active() && cancel_(h) == CancelResponse::ACCEPT; if (ok) h->canceling = true; answer("cancel_res", gid, ok); });
    }
  }

private:
  GoalFn goal_;
  CancelFn cancel_;
  AcceptedFn accepted_;
  std::map<int, std::weak_ptr<ServerGoalHandle<A>>> open_;
};

template<class A> class ClientGoalHandle
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(ClientGoalHandle<A>)
  struct WrappedResult { GoalUUID goal_id; ResultCode code = ResultCode::UNKNOWN; std::shared_ptr<typename A::Result> result; };
  using Feedback = typename A::Feedback;
  using Result = typename A::Result;
  explicit ClientGoalHandle(int gid) : gid(gid), id_(uuid_of(gid)) {}
  const GoalUUID & get_goal_id() const { return id_; }
  int8_t get_status() const { return status; }
  int gid;
  int8_t status = 2;
  std::promise<WrappedResult> promise;
  std::shared_future<WrappedResult> future = promise.get_future().share();
  std::function<void(const WrappedResult &)> done;

private:
  GoalUUID id_;
};
class ClientBase : public rclcpp::Entity
{
public:
  using SharedPtr = std::shared_ptr<ClientBase>;
  ClientBase(rclcpp::Node & n, const std::string & name, const char * type, rclcpp::CallbackGroup::SharedPtr g);
  bool action_server_is_ready() const { return action_ready(name_); }
  template<class R = int64_t, class P = std::milli> bool wait_for_action_server(std::chrono::duration<R, P> t = std::chrono::duration<R, P>(-1)) { return wait_ns(std::chrono::duration_cast<std::chrono::nanoseconds>(t).count()); }
  bool ready() override { return !work_.empty(); }
  std::function<void()> take() override { return work_.pop(); }

protected:
  bool wait_ns(int64_t ns);
  static void ask_cancel(int e, int gid);
  std::string name_;
  rclcpp::Queue work_;
};
template<class A> class Client : public ClientBase
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(Client<A>)
  using Goal = typename A::Goal;
  using GoalHandle = ClientGoalHandle<A>;
  using WrappedResult = typename GoalHandle::WrappedResult;
  using CancelResponse = action_msgs::srv::CancelGoal::Response;
  struct SendGoalOptions
  {
    std::function<void(typename GoalHandle::SharedPtr)> goal_response_callback;
    std::function<void(typename GoalHandle::SharedPtr, const std::shared_ptr<const typename A::Feedback>)> feedback_callback;
    std::function<void(const WrappedResult &)> result_callback;
  };
  Client(rclcpp::Node & n, const std::string & name, rclcpp::CallbackGroup::SharedPtr g) : ClientBase(n, name, A::_type, std::move(g)) {}
  std::shared_future<typename GoalHandle::SharedPtr> async_send_goal(const Goal & g, const SendGoalOptions & o = SendGoalOptions())
  {
    static int next = 0;
    int rid = ++next;
    auto & w = waiting_[rid];
    w.options = o;
    auto f = w.promise.get_future().share();
    auto b = n2r::pack(g);
    n2r_send(n2r::SEND_GOAL, id, rid, b.data(), b.size());
    return f;
  }
  std::shared_future<WrappedResult> async_get_result(typename GoalHandle::SharedPtr h, std::function<void(const WrappedResult &)> f = nullptr) { if (f) h->done = f; return h->future; }
  std::shared_future<std::shared_ptr<CancelResponse>> async_cancel_goal(typename GoalHandle::SharedPtr h, std::function<void(std::shared_ptr<CancelResponse>)> f = nullptr)
  {
    auto p = std::make_shared<std::promise<std::shared_ptr<CancelResponse>>>();
    cancels_[h->gid] = [p, f](bool ok) { auto r = std::make_shared<CancelResponse>(); r->return_code = ok ? 0 : 1; if (ok) r->goals_canceling.resize(1); p->set_value(r); if (f) f(r); };
    ask_cancel(id, h->gid);
    return p->get_future().share();
  }
  void on(int kind, int a, int b, const uint8_t * p, size_t n) override
  {
    if (kind == n2r::ACCEPTED) work_.push([this, a, b] {
      auto it = waiting_.find(a);
      if (it == waiting_.end()) return;
      typename GoalHandle::SharedPtr h;
      if (b) { h = std::make_shared<GoalHandle>(b); h->done = it->second.options.result_callback; goals_[b] = {h, it->second.options}; }
      auto o = it->second.options;
      it->second.promise.set_value(h);
      waiting_.erase(it);
      if (o.goal_response_callback) o.goal_response_callback(h);
    });
    if (kind == n2r::FEEDBACK) { auto f = std::make_shared<typename A::Feedback>(); n2r::unpack(p, n, *f); work_.push([this, a, f] { auto it = goals_.find(a); if (it != goals_.end() && it->second.options.feedback_callback) it->second.options.feedback_callback(it->second.handle, f); }); }
    if (kind == n2r::RESULT) {
      auto r = std::make_shared<typename A::Result>();
      n2r::unpack(p, n, *r);
      work_.push([this, a, b, r] { auto it = goals_.find(a); if (it == goals_.end()) return; auto h = it->second.handle; h->status = static_cast<int8_t>(b); WrappedResult w; w.goal_id = h->get_goal_id(); w.code = static_cast<ResultCode>(b); w.result = r; h->promise.set_value(w); goals_.erase(it); if (h->done) h->done(w); });
    }
    if (kind == n2r::CANCELED) work_.push([this, a, b] { auto it = cancels_.find(a); if (it == cancels_.end()) return; auto f = it->second; cancels_.erase(it); f(b != 0); });
  }

private:
  struct Waiting { std::promise<typename GoalHandle::SharedPtr> promise; SendGoalOptions options; };
  struct Running { typename GoalHandle::SharedPtr handle; SendGoalOptions options; };
  std::map<int, Waiting> waiting_;
  std::map<int, Running> goals_;
  std::map<int, std::function<void(bool)>> cancels_;
};
template<class A, class N> std::shared_ptr<Server<A>> create_server(N node, const std::string & name, typename Server<A>::GoalFn g, typename Server<A>::CancelFn c, typename Server<A>::AcceptedFn a, const auto &... rest)
{
  rclcpp::CallbackGroup::SharedPtr gr;
  ([&](const auto & x) { if constexpr (std::is_same_v<std::decay_t<decltype(x)>, rclcpp::CallbackGroup::SharedPtr>) gr = x; }(rest), ...);
  auto s = std::make_shared<Server<A>>(*node, name, std::move(g), std::move(c), std::move(a), node->pick(gr));
  node->attach(s);
  return s;
}
template<class A, class N> std::shared_ptr<Client<A>> create_client(N node, const std::string & name, rclcpp::CallbackGroup::SharedPtr g = nullptr) { auto c = std::make_shared<Client<A>>(*node, name, node->pick(g)); node->attach(c); return c; }
}  // namespace rclcpp_action
#pragma clang attribute pop
