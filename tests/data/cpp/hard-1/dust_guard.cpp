#include <chrono>
#include <memory>
#include <string>

#include "cleaner_interfaces/msg/panel_reading.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"
#include "std_srvs/srv/trigger.hpp"

using namespace std::chrono_literals;
using cleaner_interfaces::msg::PanelReading;
using std_srvs::srv::Trigger;

class DustGuard : public rclcpp::Node
{
public:
  DustGuard() : Node("dust_guard")
  {
    declare_parameter("min_power", 150.0);
    declare_parameter("timeout", 1.0);
    last_ = now();
    pub_ = create_publisher<std_msgs::msg::String>(
      "/cleaner/dust", rclcpp::QoS(1).transient_local());
    sub_ = create_subscription<PanelReading>(
      "/cleaner/panel", rclcpp::SensorDataQoS(),
      [this](const PanelReading & msg) { on_message(msg); });
    reset_ = create_service<Trigger>(
      "/cleaner/reset",
      [this](const Trigger::Request::SharedPtr, Trigger::Response::SharedPtr response) {
        response->success = fine_;
        response->message = fine_ ? "The robot may go on" : "There is still a problem";
        if (fine_) {
          say("CLEAN");
        }
      });
    timer_ = create_wall_timer(100ms, [this]() {
      if ((now() - last_).seconds() > get_parameter("timeout").as_double()) {
        fine_ = false;
        say("NO DATA");
      }
    });
    say("CLEAN");
  }

private:
  void say(const std::string & status)
  {
    if (status == status_) {
      return;
    }
    status_ = status;
    std_msgs::msg::String msg;
    msg.data = status;
    pub_->publish(msg);
  }
  void on_message(const PanelReading & msg)
  {
    last_ = now();
    fine_ = msg.voltage * msg.current >= get_parameter("min_power").as_double();
    if (!fine_) {
      say("DUSTY");
    }
  }

  bool fine_ = true;
  std::string status_;
  rclcpp::Time last_;
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr pub_;
  rclcpp::Subscription<PanelReading>::SharedPtr sub_;
  rclcpp::Service<Trigger>::SharedPtr reset_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<DustGuard>());
  rclcpp::shutdown();
  return 0;
}
