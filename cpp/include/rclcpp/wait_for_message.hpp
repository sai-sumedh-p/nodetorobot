#pragma once
#include "rclcpp/rclcpp.hpp"
namespace rclcpp
{
// Waits until one message has arrived on a topic. False when the time is over.
template<class T, class R = int64_t, class P = std::milli> bool wait_for_message(T & out, const Node::SharedPtr & node, const std::string & topic, std::chrono::duration<R, P> time_to_wait = std::chrono::duration<R, P>(-1), const QoS & qos = SystemDefaultsQoS())
{
  std::promise<void> got;
  auto done = got.get_future().share();
  bool first = true;
  auto sub = node->create_subscription<T>(topic, qos, [&](const T & m) { if (first) { first = false; out = m; got.set_value(); } });
  executors::SingleThreadedExecutor e;
  e.add_node(node);
  return e.spin_until_future_complete(done, std::chrono::duration_cast<std::chrono::nanoseconds>(time_to_wait)) == FutureReturnCode::SUCCESS;
}
}  // namespace rclcpp
