// Two callbacks in a reentrant group change one member without a lock.
#include <mutex>
#include <thread>
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/int32.hpp"
using namespace std::chrono_literals;
class Counter : public rclcpp::Node
{
public:
  explicit Counter(const rclcpp::NodeOptions & o) : Node("counter", o)
  {
    group_ = create_callback_group(rclcpp::CallbackGroupType::Reentrant);
    a_ = create_wall_timer(2ms, [this] { add(); }, group_);
    b_ = create_wall_timer(2ms, [this] { add(); }, group_);
    stop_ = create_wall_timer(1s, [this] { std::lock_guard<std::mutex> lock(mutex_); a_->cancel(); b_->cancel(); stop_->cancel(); RCLCPP_INFO(get_logger(), "calls %d total %d lost %s", calls_.load(), total_, calls_.load() > total_ ? "some" : "none"); });
  }
  void add()
  {
#ifdef LOCKED
    std::lock_guard<std::mutex> lock(mutex_);
#endif
    calls_++;
    int old = total_;
    for (int i = 0; i < 300; i++) noise_[static_cast<size_t>(i % 8)] = old * i;
    total_ = old + 1;
  }

private:
  rclcpp::CallbackGroup::SharedPtr group_;
  rclcpp::TimerBase::SharedPtr a_, b_, stop_;
  std::mutex mutex_;
  std::atomic<int> calls_ = 0;
  int total_ = 0;
  volatile int noise_[8] = {};
};
int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::executors::MultiThreadedExecutor ex;
  auto n = std::make_shared<Counter>(rclcpp::NodeOptions());
  ex.add_node(n);
  ex.spin();
  rclcpp::shutdown();
}
