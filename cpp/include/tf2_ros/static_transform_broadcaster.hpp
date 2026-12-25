#pragma once
#include <algorithm>
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "rclcpp/rclcpp.hpp"
#include "tf2_msgs/msg/tf_message.hpp"
namespace tf2_ros
{
class StaticTransformBroadcaster
{
public:
  template<class N> explicit StaticTransformBroadcaster(N && node) { rclcpp::QoS q(1); q.transient_local(); if constexpr (std::is_base_of_v<rclcpp::Node, std::remove_cvref_t<N>>) pub_ = node.template create_publisher<tf2_msgs::msg::TFMessage>("/tf_static", q); else pub_ = node->template create_publisher<tf2_msgs::msg::TFMessage>("/tf_static", q); }
  void sendTransform(const geometry_msgs::msg::TransformStamped & t) { std::erase_if(all_.transforms, [&](auto & x) { return x.child_frame_id == t.child_frame_id; }); all_.transforms.push_back(t); pub_->publish(all_); }
  void sendTransform(const std::vector<geometry_msgs::msg::TransformStamped> & v) { for (auto & t : v) sendTransform(t); }

private:
  tf2_msgs::msg::TFMessage all_;
  rclcpp::Publisher<tf2_msgs::msg::TFMessage>::SharedPtr pub_;
};
}
