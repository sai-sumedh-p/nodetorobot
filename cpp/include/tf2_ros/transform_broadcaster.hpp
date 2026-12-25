#pragma once
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "rclcpp/rclcpp.hpp"
#include "tf2_msgs/msg/tf_message.hpp"
namespace tf2_ros
{
class TransformBroadcaster
{
public:
  template<class N> explicit TransformBroadcaster(N && node, const rclcpp::QoS & q = rclcpp::QoS(100)) { if constexpr (std::is_base_of_v<rclcpp::Node, std::remove_cvref_t<N>>) make(node, q); else make(*node, q); }
  void sendTransform(const geometry_msgs::msg::TransformStamped & t) { sendTransform(std::vector<geometry_msgs::msg::TransformStamped>{t}); }
  void sendTransform(const std::vector<geometry_msgs::msg::TransformStamped> & t) { tf2_msgs::msg::TFMessage m; m.transforms = t; pub_->publish(m); }

private:
  void make(rclcpp::Node & n, const rclcpp::QoS & q) { pub_ = n.create_publisher<tf2_msgs::msg::TFMessage>("/tf", q); }
  rclcpp::Publisher<tf2_msgs::msg::TFMessage>::SharedPtr pub_;
};
}
