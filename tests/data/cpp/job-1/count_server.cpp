#include <chrono>
#include <memory>
#include <thread>

#include "library_interfaces/action/count_shelves.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"

using namespace std::chrono_literals;
using library_interfaces::action::CountShelves;
using GoalHandle = rclcpp_action::ServerGoalHandle<CountShelves>;

class CountServer : public rclcpp::Node
{
public:
  CountServer() : Node("count_server")
  {
    server_ = rclcpp_action::create_server<CountShelves>(
      this, "/library/count",
      [](const rclcpp_action::GoalUUID &, std::shared_ptr<const CountShelves::Goal> goal) {
        return goal->shelves < 1 || goal->shelves > 12 ?
               rclcpp_action::GoalResponse::REJECT :
               rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE;
      },
      [](const std::shared_ptr<GoalHandle>) { return rclcpp_action::CancelResponse::ACCEPT; },
      [this](const std::shared_ptr<GoalHandle> goal) {
        std::thread([this, goal]() { work(goal); }).detach();
      });
  }

private:
  void work(const std::shared_ptr<GoalHandle> goal)
  {
    auto result = std::make_shared<CountShelves::Result>();
    auto feedback = std::make_shared<CountShelves::Feedback>();
    const int wanted = goal->get_goal()->shelves;
    for (int shelf = 1; shelf <= wanted; shelf++) {
      std::this_thread::sleep_for(600ms);
      result->counted = shelf;
      result->books = shelf * 30;
      if (goal->is_canceling()) {
        goal->canceled(result);
        RCLCPP_INFO(get_logger(), "Stopped after %d shelves", shelf);
        return;
      }
      feedback->done = shelf;
      goal->publish_feedback(feedback);
    }
    goal->succeed(result);
    RCLCPP_INFO(get_logger(), "Counted %d shelves", wanted);
  }

  rclcpp_action::Server<CountShelves>::SharedPtr server_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<CountServer>());
  rclcpp::shutdown();
  return 0;
}
