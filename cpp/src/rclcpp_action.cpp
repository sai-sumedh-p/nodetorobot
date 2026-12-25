#include "rclcpp_action/rclcpp_action.hpp"

#include "n2r/graph.hpp"

using n2r::Json;
namespace rclcpp_action
{
GoalUUID uuid_of(int gid) { GoalUUID u; uint32_t x = static_cast<uint32_t>(gid) * 2654435761u + 77; for (auto & b : u) { x ^= x << 13; x ^= x >> 17; x ^= x << 5; b = static_cast<uint8_t>(x); } return u; }
std::string to_string(const GoalUUID & id) { std::string s; char b[3]; for (auto x : id) { snprintf(b, sizeof b, "%02x", x); s += b; } return s; }
bool action_ready(const std::string & n) { return rclcpp::graph().actions.count(n) > 0; }
ServerBase::ServerBase(rclcpp::Node & n, const std::string & name, const char * type, rclcpp::CallbackGroup::SharedPtr g) : Entity(std::move(g), 4) { Json()("op", "aserver")("n", n.id())("e", id)("name", n.resolve(name))("type", type).send(); }
void ServerBase::answer(const char * op, int gid, bool ok) { Json()("op", op)("gid", gid)("ok", ok).send(); }
ClientBase::ClientBase(rclcpp::Node & n, const std::string & name, const char * type, rclcpp::CallbackGroup::SharedPtr g) : Entity(std::move(g), 4), name_(n.resolve(name)) { rclcpp::graph(); Json()("op", "aclient")("n", n.id())("e", id)("name", name_)("type", type).send(); }
void ClientBase::ask_cancel(int e, int gid) { Json()("op", "cancel")("e", e)("gid", gid).send(); }
bool ClientBase::wait_ns(int64_t ns)
{
  int64_t end = ns < 0 ? INT64_MAX : n2r::now_ns() + ns;
  n2r::sleep_ms(0);
  while (!action_server_is_ready()) { if (!n2r::running() || n2r::now_ns() >= end) return false; n2r::wait_events(end); }
  return true;
}
}  // namespace rclcpp_action
