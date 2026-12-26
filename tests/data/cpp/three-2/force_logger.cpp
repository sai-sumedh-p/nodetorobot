#include <memory>
#include <string>

#include "polisher_interfaces/msg/tool_force.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

using polisher_interfaces::msg::ToolForce;

class ForceLogger : public rclcpp::Node
{
public:
  ForceLogger() : Node("force_logger")
  {
    a_ = create_subscription<ToolForce>("/polisher/force", 10, [this](const ToolForce & m) {
      RCLCPP_INFO(
        get_logger(), "%s | force %.2f %.2f %.2f | speed %.2f | %s", m.arm_name.c_str(), m.force.x,
        m.force.y, m.force.z, m.tool_speed, status_.c_str());
    });
    b_ = create_subscription<std_msgs::msg::String>(
      "/polisher/contact", 10, [this](const std_msgs::msg::String & m) { status_ = m.data; });
  }

private:
  std::string status_ = "no status yet";
  rclcpp::Subscription<ToolForce>::SharedPtr a_;
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr b_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<ForceLogger>());
  rclcpp::shutdown();
  return 0;
}
