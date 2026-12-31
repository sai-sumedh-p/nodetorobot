# actions-py
## A package only for the type
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 custom_action_interfaces
@run 1 mkdir custom_action_interfaces/action
## Write the .action file
Three parts, with `---` between them: the goal, the result, the feedback. In this order.
@file ~/ros2_ws/src/custom_action_interfaces/action/Fibonacci.action
```
int32 order
---
int32[] sequence
---
int32[] partial_sequence
```
## CMakeLists.txt and package.xml
The same lines as for messages and services.
@add ~/ros2_ws/src/custom_action_interfaces/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "action/Fibonacci.action"
)
```
@add ~/ros2_ws/src/custom_action_interfaces/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>
```
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-select custom_action_interfaces
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 interface show custom_action_interfaces/action/Fibonacci
@see int32[] partial_sequence
## A package for the nodes
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 custom_action_py --dependencies rclpy custom_action_interfaces
## The server
It sends feedback after every new number, and stops when somebody cancels. For that it needs a second thread: one works, the other one listens.
@file ~/ros2_ws/src/custom_action_py/custom_action_py/server.py
```py
import time

import rclpy
from custom_action_interfaces.action import Fibonacci
from rclpy.action import ActionServer, CancelResponse
from rclpy.callback_groups import ReentrantCallbackGroup
from rclpy.executors import ExternalShutdownException, MultiThreadedExecutor
from rclpy.node import Node


class FibonacciServer(Node):
    def __init__(self):
        super().__init__('fibonacci_action_server')
        self.server = ActionServer(
            self, Fibonacci, 'fibonacci', self.execute,
            cancel_callback=lambda goal: CancelResponse.ACCEPT,
            callback_group=ReentrantCallbackGroup())

    def execute(self, goal_handle):
        self.get_logger().info('Executing goal...')
        feedback = Fibonacci.Feedback()
        feedback.partial_sequence = [0, 1]
        for i in range(1, goal_handle.request.order):
            if goal_handle.is_cancel_requested:
                goal_handle.canceled()
                self.get_logger().info('Goal canceled')
                return Fibonacci.Result(sequence=feedback.partial_sequence)
            feedback.partial_sequence.append(
                feedback.partial_sequence[i] + feedback.partial_sequence[i - 1])
            goal_handle.publish_feedback(feedback)
            time.sleep(1.0)

        goal_handle.succeed()
        return Fibonacci.Result(sequence=feedback.partial_sequence)


def main():
    rclpy.init()
    node = FibonacciServer()
    executor = MultiThreadedExecutor()
    executor.add_node(node)
    try:
        executor.spin()
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
## The client
Two answers come back, one after the other: first "accepted or not", later the result.
@file ~/ros2_ws/src/custom_action_py/custom_action_py/client.py
```py
import rclpy
from custom_action_interfaces.action import Fibonacci
from rclpy.action import ActionClient
from rclpy.node import Node


class FibonacciClient(Node):
    def __init__(self):
        super().__init__('fibonacci_action_client')
        self.client = ActionClient(self, Fibonacci, 'fibonacci')

    def send(self, order):
        self.client.wait_for_server()
        sent = self.client.send_goal_async(
            Fibonacci.Goal(order=order), feedback_callback=self.on_feedback)
        rclpy.spin_until_future_complete(self, sent)

        goal_handle = sent.result()
        if not goal_handle.accepted:
            self.get_logger().error('Goal rejected')
            return None
        self.get_logger().info('Goal accepted')

        done = goal_handle.get_result_async()
        rclpy.spin_until_future_complete(self, done)
        return done.result().result

    def on_feedback(self, msg):
        self.get_logger().info(f'Feedback: {list(msg.feedback.partial_sequence)}')


def main():
    rclpy.init()
    node = FibonacciClient()
    result = node.send(5)
    if result:
        node.get_logger().info(f'Result: {list(result.sequence)}')
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/custom_action_py/setup.py after 'console_scripts': [
```py
            'server = custom_action_py.server:main',
            'client = custom_action_py.client:main',
```
## Build and run
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to custom_action_py
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run custom_action_py server
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run custom_action_py client
@see Result: [0, 1, 1, 2, 3, 5]
## Check it from outside
@run 2 ros2 action list -t
@see /fibonacci [custom_action_interfaces/action/Fibonacci]
@run 2 ros2 action send_goal --feedback /fibonacci custom_action_interfaces/action/Fibonacci "{order: 5}"
@see SUCCEEDED
Try a bigger number, and press Ctrl+C on the way: the server says `Goal canceled`.

# actions-cpp
## A package only for the type
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 custom_action_interfaces
@run 1 mkdir custom_action_interfaces/action
## Write the .action file
Three parts, with `---` between them: the goal, the result, the feedback. In this order.
@file ~/ros2_ws/src/custom_action_interfaces/action/Fibonacci.action
```
int32 order
---
int32[] sequence
---
int32[] partial_sequence
```
## CMakeLists.txt and package.xml
The same lines as for messages and services.
@add ~/ros2_ws/src/custom_action_interfaces/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "action/Fibonacci.action"
)
```
@add ~/ros2_ws/src/custom_action_interfaces/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>
```
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-select custom_action_interfaces
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 interface show custom_action_interfaces/action/Fibonacci
@see int32[] partial_sequence
## A package for the nodes
Actions have a library of their own: `rclcpp_action`.
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 custom_action_cpp --dependencies rclcpp rclcpp_action custom_action_interfaces
## The server
Three functions: is the goal all right, may it be cancelled, and do the work. The work gets a thread of its own, so that the node can still hear "cancel".
@file ~/ros2_ws/src/custom_action_cpp/src/server.cpp
```cpp
#include <memory>
#include <thread>

#include "custom_action_interfaces/action/fibonacci.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"

using custom_action_interfaces::action::Fibonacci;
using GoalHandle = rclcpp_action::ServerGoalHandle<Fibonacci>;

class FibonacciServer : public rclcpp::Node
{
public:
  FibonacciServer() : Node("fibonacci_action_server")
  {
    server_ = rclcpp_action::create_server<Fibonacci>(
      this, "fibonacci",
      [this](const rclcpp_action::GoalUUID &, std::shared_ptr<const Fibonacci::Goal> goal) {
        RCLCPP_INFO(get_logger(), "Received goal request with order %d", goal->order);
        return rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE;
      },
      [](const std::shared_ptr<GoalHandle>) { return rclcpp_action::CancelResponse::ACCEPT; },
      [this](const std::shared_ptr<GoalHandle> handle) {
        std::thread([this, handle]() { execute(handle); }).detach();
      });
  }

private:
  void execute(const std::shared_ptr<GoalHandle> handle)
  {
    RCLCPP_INFO(get_logger(), "Executing goal...");
    auto feedback = std::make_shared<Fibonacci::Feedback>();
    auto result = std::make_shared<Fibonacci::Result>();
    auto & numbers = feedback->partial_sequence;
    numbers = {0, 1};
    rclcpp::Rate rate(1);
    for (int i = 1; i < handle->get_goal()->order && rclcpp::ok(); ++i) {
      if (handle->is_canceling()) {
        result->sequence = numbers;
        handle->canceled(result);
        RCLCPP_INFO(get_logger(), "Goal canceled");
        return;
      }
      numbers.push_back(numbers[i] + numbers[i - 1]);
      handle->publish_feedback(feedback);
      rate.sleep();
    }
    if (rclcpp::ok()) {
      result->sequence = numbers;
      handle->succeed(result);
    }
  }

  rclcpp_action::Server<Fibonacci>::SharedPtr server_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<FibonacciServer>());
  rclcpp::shutdown();
  return 0;
}
```
## The client
Two answers come back, one after the other: first "accepted or not", later the result.
@file ~/ros2_ws/src/custom_action_cpp/src/client.cpp
```cpp
#include <memory>
#include <sstream>
#include <string>
#include <vector>

#include "custom_action_interfaces/action/fibonacci.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"

using custom_action_interfaces::action::Fibonacci;
using GoalHandle = rclcpp_action::ClientGoalHandle<Fibonacci>;

std::string text(const std::vector<int32_t> & numbers)
{
  std::ostringstream out;
  for (int n : numbers) {
    out << n << " ";
  }
  return out.str();
}

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("fibonacci_action_client");
  auto client = rclcpp_action::create_client<Fibonacci>(node, "fibonacci");
  client->wait_for_action_server();

  Fibonacci::Goal goal;
  goal.order = 5;
  rclcpp_action::Client<Fibonacci>::SendGoalOptions options;
  options.feedback_callback =
    [node](GoalHandle::SharedPtr, const std::shared_ptr<const Fibonacci::Feedback> feedback) {
      RCLCPP_INFO(node->get_logger(), "Feedback: %s", text(feedback->partial_sequence).c_str());
    };

  auto sent = client->async_send_goal(goal, options);
  rclcpp::spin_until_future_complete(node, sent);
  auto handle = sent.get();
  if (!handle) {
    RCLCPP_ERROR(node->get_logger(), "Goal rejected");
    return 1;
  }
  RCLCPP_INFO(node->get_logger(), "Goal accepted");

  auto done = client->async_get_result(handle);
  rclcpp::spin_until_future_complete(node, done);
  auto answer = done.get();
  if (answer.code == rclcpp_action::ResultCode::SUCCEEDED) {
    RCLCPP_INFO(node->get_logger(), "Result: %s", text(answer.result->sequence).c_str());
  }
  rclcpp::shutdown();
  return 0;
}
```
## Both programs in CMakeLists.txt
@add ~/ros2_ws/src/custom_action_cpp/CMakeLists.txt after find_package(custom_action_interfaces REQUIRED)
```cmake

add_executable(server src/server.cpp)
target_link_libraries(server PUBLIC
  rclcpp::rclcpp rclcpp_action::rclcpp_action custom_action_interfaces::custom_action_interfaces)

add_executable(client src/client.cpp)
target_link_libraries(client PUBLIC
  rclcpp::rclcpp rclcpp_action::rclcpp_action custom_action_interfaces::custom_action_interfaces)

install(TARGETS server client
  DESTINATION lib/${PROJECT_NAME})
```
## Build and run
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to custom_action_cpp
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run custom_action_cpp server
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run custom_action_cpp client
@see Result: 0 1 1 2 3 5
## Check it from outside
@run 2 ros2 action list -t
@see /fibonacci [custom_action_interfaces/action/Fibonacci]
@run 2 ros2 action send_goal --feedback /fibonacci custom_action_interfaces/action/Fibonacci "{order: 5}"
@see SUCCEEDED
Try a bigger number, and press Ctrl+C on the way: the server says `Goal canceled`.
