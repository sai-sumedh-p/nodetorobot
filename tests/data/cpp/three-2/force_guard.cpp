#include <cmath>
#include <memory>
#include <string>

#include "polisher_interfaces/msg/tool_force.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

using polisher_interfaces::msg::ToolForce;

class ForceGuard : public rclcpp::Node
{
public:
  ForceGuard() : Node("force_guard")
  {
    declare_parameter("max_force", 35.0);
    pub_ = create_publisher<std_msgs::msg::String>("/polisher/contact", 10);
    sub_ = create_subscription<ToolForce>(
      "/polisher/force", 10, [this](const ToolForce & msg) { on_message(msg); });
  }

private:
  void on_message(const ToolForce & msg)
  {
    const double limit = get_parameter("max_force").as_double();
    const double strength = std::sqrt(
      msg.force.x * msg.force.x + msg.force.y * msg.force.y + msg.force.z * msg.force.z);
    std_msgs::msg::String out;
    out.data = strength > limit ? "TOO HARD: " + std::to_string(strength) : "GENTLE: " + std::to_string(strength);
    pub_->publish(out);
  }
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr pub_;
  rclcpp::Subscription<ToolForce>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<ForceGuard>());
  rclcpp::shutdown();
  return 0;
}
