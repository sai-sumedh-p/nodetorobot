#include "rclcpp_lifecycle/lifecycle_node.hpp"
#include "std_msgs/msg/string.hpp"
using rclcpp_lifecycle::node_interfaces::LifecycleNodeInterface;
class Lamp : public rclcpp_lifecycle::LifecycleNode
{
public:
  Lamp() : LifecycleNode("lamp") {}
  CallbackReturn on_configure(const rclcpp_lifecycle::State & s) override
  {
    RCLCPP_INFO(get_logger(), "configure from %s", s.label().c_str());
    pub_ = create_publisher<std_msgs::msg::String>("light", 10);
    timer_ = create_wall_timer(std::chrono::milliseconds(250), [this] { std_msgs::msg::String m; m.data = "on"; pub_->publish(m); });
    return CallbackReturn::SUCCESS;
  }
  CallbackReturn on_activate(const rclcpp_lifecycle::State & s) override { LifecycleNode::on_activate(s); RCLCPP_INFO(get_logger(), "active"); return CallbackReturn::SUCCESS; }
  CallbackReturn on_deactivate(const rclcpp_lifecycle::State & s) override { LifecycleNode::on_deactivate(s); return CallbackReturn::SUCCESS; }

private:
  rclcpp_lifecycle::LifecyclePublisher<std_msgs::msg::String>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};
int main(int argc, char ** argv) { rclcpp::init(argc, argv); auto n = std::make_shared<Lamp>(); rclcpp::spin(n); rclcpp::shutdown(); }
