#include <chrono>
#include <cmath>
#include <memory>

#include "polisher_interfaces/msg/tool_force.hpp"
#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;
using polisher_interfaces::msg::ToolForce;

class ForceSensor : public rclcpp::Node
{
public:
  ForceSensor() : Node("force_sensor")
  {
    pub_ = create_publisher<ToolForce>("/polisher/force", 10);
    timer_ = create_wall_timer(200ms, [this]() { tick(); });
  }

private:
  void tick()
  {
    ToolForce msg;
    msg.arm_name = "polisher_2";
    msg.force.x = 10.0 * std::sin(n_ * 0.3);
    msg.force.y = 5.0;
    msg.force.z = 30.0 + 10.0 * std::sin(n_ * 0.2);
    msg.tool_speed = 100.0 + n_ % 10;
    n_++;
    pub_->publish(msg);
  }
  int n_ = 0;
  rclcpp::Publisher<ToolForce>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<ForceSensor>());
  rclcpp::shutdown();
  return 0;
}
