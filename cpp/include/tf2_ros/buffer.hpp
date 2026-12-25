// Remembers transforms for ten seconds and answers questions about them.
#pragma once
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "rclcpp/rclcpp.hpp"
#include "tf2/LinearMath/Transform.hpp"
#include "tf2/exceptions.hpp"
#include "tf2/time.hpp"
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)

namespace tf2
{
template<class A, class B> void doTransform(const A & in, B & out, const geometry_msgs::msg::TransformStamped & t);
}
namespace tf2_ros
{
inline tf2::Duration fromRclcpp(const rclcpp::Duration & d) { return tf2::Duration(d.nanoseconds()); }
inline tf2::TimePoint fromMsg(const builtin_interfaces::msg::Time & t) { return tf2::TimePoint(tf2::Duration(static_cast<int64_t>(t.sec) * 1000000000 + t.nanosec)); }
class Buffer
{
public:
  using SharedPtr = std::shared_ptr<Buffer>;
  explicit Buffer(rclcpp::Clock::SharedPtr clock, tf2::Duration cache = std::chrono::seconds(10));
  ~Buffer();
  geometry_msgs::msg::TransformStamped lookupTransform(const std::string & target, const std::string & source, const tf2::TimePoint & time) const;
  geometry_msgs::msg::TransformStamped lookupTransform(const std::string & target, const std::string & source, const tf2::TimePoint & time, tf2::Duration timeout) const;
  geometry_msgs::msg::TransformStamped lookupTransform(const std::string & target, const std::string & source, const rclcpp::Time & time, const rclcpp::Duration & timeout = rclcpp::Duration::from_nanoseconds(0)) const { return lookupTransform(target, source, tf2::TimePoint(tf2::Duration(time.nanoseconds())), tf2::Duration(timeout.nanoseconds())); }
  bool canTransform(const std::string & target, const std::string & source, const tf2::TimePoint & time, std::string * error = nullptr) const;
  bool canTransform(const std::string & target, const std::string & source, const tf2::TimePoint & time, tf2::Duration timeout, std::string * error = nullptr) const;
  bool canTransform(const std::string & target, const std::string & source, const rclcpp::Time & time, const rclcpp::Duration & timeout = rclcpp::Duration::from_nanoseconds(0), std::string * error = nullptr) const { return canTransform(target, source, tf2::TimePoint(tf2::Duration(time.nanoseconds())), tf2::Duration(timeout.nanoseconds()), error); }
  template<class T> T transform(const T & in, const std::string & target, tf2::Duration timeout = tf2::Duration::zero()) const { T out; tf2::doTransform(in, out, lookupTransform(target, in.header.frame_id, fromMsg(in.header.stamp), timeout)); return out; }
  template<class T> T & transform(const T & in, T & out, const std::string & target, tf2::Duration timeout = tf2::Duration::zero()) const { out = transform(in, target, timeout); return out; }
  bool setTransform(const geometry_msgs::msg::TransformStamped & t, const std::string & authority, bool is_static = false);
  std::string allFramesAsString() const;
  void clear();

private:
  struct Impl;
  std::unique_ptr<Impl> i_;
};
}  // namespace tf2_ros
#pragma clang attribute pop
