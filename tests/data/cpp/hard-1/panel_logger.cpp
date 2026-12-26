#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

class PanelLogger : public rclcpp::Node
{
public:
  PanelLogger() : Node("panel_logger")
  {
    sub_ = create_subscription<std_msgs::msg::String>(
      "/cleaner/dust", rclcpp::QoS(1).transient_local(), [this](const std_msgs::msg::String & msg) {
        RCLCPP_INFO(get_logger(), "The status is now: %s", msg.data.c_str());
      });
  }

private:
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<PanelLogger>());
  rclcpp::shutdown();
  return 0;
}
