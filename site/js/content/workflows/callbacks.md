# callbacks-py
## What you will build
The most famous trap in ROS 2: a timer asks a service and waits for the answer. Written the simple way, the answer never comes, although the service has sent it. You will see it fail, and then repair it with **callback groups**.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 cb_group_demo_py --dependencies rclpy std_srvs
## A service that answers
@file ~/ros2_ws/src/cb_group_demo_py/cb_group_demo_py/service_node.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_srvs.srv import Empty


class ServiceNode(Node):
    def __init__(self):
        super().__init__('service_node')
        self.create_service(Empty, 'test_service', self.on_request)

    def on_request(self, request, response):
        self.get_logger().info('Received request, responding...')
        return response


def main():
    rclpy.init()
    node = ServiceNode()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
## A client that asks in a timer
Look at the two groups. With `separate` switched off, the timer and the client share one group, and only one of the two may run at a time.
@file ~/ros2_ws/src/cb_group_demo_py/cb_group_demo_py/client_node.py
```py
from threading import Event

import rclpy
from rclpy.callback_groups import MutuallyExclusiveCallbackGroup
from rclpy.executors import ExternalShutdownException, MultiThreadedExecutor
from rclpy.node import Node
from std_srvs.srv import Empty


class ClientNode(Node):
    def __init__(self):
        super().__init__('client_node')
        separate = self.declare_parameter('separate', True).value
        client_group = MutuallyExclusiveCallbackGroup()
        timer_group = MutuallyExclusiveCallbackGroup() if separate else client_group
        self.client = self.create_client(Empty, 'test_service', callback_group=client_group)
        self.create_timer(1.0, self.on_timer, callback_group=timer_group)

    def on_timer(self):
        self.get_logger().info('Sending request')
        answered = Event()
        future = self.client.call_async(Empty.Request())
        future.add_done_callback(lambda _: answered.set())
        if answered.wait(timeout=3.0):  # waits here for the answer
            self.get_logger().info('Received response')
        else:
            self.get_logger().warning('No answer after three seconds')


def main():
    rclpy.init()
    node = ClientNode()
    executor = MultiThreadedExecutor()  # two callbacks at once need two threads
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
@add ~/ros2_ws/src/cb_group_demo_py/setup.py after 'console_scripts': [
```py
            'service_node = cb_group_demo_py.service_node:main',
            'client_node = cb_group_demo_py.client_node:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cb_group_demo_py
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 run cb_group_demo_py service_node
## See it fail
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run cb_group_demo_py client_node --ros-args -p separate:=false
@see No answer after three seconds
The service has answered. But nobody may take the answer: the timer is still waiting and holds the key to the group. Without the time limit it would wait forever, and not even Ctrl+C would help. So never wait without a limit.
## See it work
Stop it with Ctrl+C. The same program, with two groups:
@run 2 ros2 run cb_group_demo_py client_node
@see Received response
**What to remember:** if a callback waits for something, that something needs **another group** and **another thread**. One of the two alone is not enough.

# callbacks-cpp
## What you will build
The most famous trap in ROS 2: a timer asks a service and waits for the answer. Written the simple way, the answer never comes, although the service has sent it. You will see it fail, and then repair it with **callback groups**.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 cb_group_demo_cpp --dependencies rclcpp std_srvs
## A service that answers
@file ~/ros2_ws/src/cb_group_demo_cpp/src/service_node.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/empty.hpp"

using std_srvs::srv::Empty;

class ServiceNode : public rclcpp::Node
{
public:
  ServiceNode() : Node("service_node")
  {
    service_ = create_service<Empty>(
      "test_service", [this](const Empty::Request::SharedPtr, Empty::Response::SharedPtr) {
        RCLCPP_INFO(get_logger(), "Received request, responding...");
      });
  }

private:
  rclcpp::Service<Empty>::SharedPtr service_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<ServiceNode>());
  rclcpp::shutdown();
  return 0;
}
```
## A client that asks in a timer
Look at the two groups. With `separate` switched off, the timer and the client share one group, and only one of the two may run at a time.
@file ~/ros2_ws/src/cb_group_demo_cpp/src/client_node.cpp
```cpp
#include <chrono>
#include <future>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/empty.hpp"

using std_srvs::srv::Empty;
using namespace std::chrono_literals;

class ClientNode : public rclcpp::Node
{
public:
  ClientNode() : Node("client_node")
  {
    bool separate = declare_parameter("separate", true);
    client_group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);
    timer_group_ = separate ?
      create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive) : client_group_;
    client_ = create_client<Empty>("test_service", rclcpp::ServicesQoS(), client_group_);
    timer_ = create_wall_timer(1s, [this]() { on_timer(); }, timer_group_);
  }

private:
  void on_timer()
  {
    RCLCPP_INFO(get_logger(), "Sending request");
    auto future = client_->async_send_request(std::make_shared<Empty::Request>());
    if (future.wait_for(3s) == std::future_status::ready) {  // waits here for the answer
      RCLCPP_INFO(get_logger(), "Received response");
    } else {
      RCLCPP_WARN(get_logger(), "No answer after three seconds");
    }
  }

  rclcpp::CallbackGroup::SharedPtr client_group_, timer_group_;
  rclcpp::Client<Empty>::SharedPtr client_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<ClientNode>();
  rclcpp::executors::MultiThreadedExecutor executor;  // two callbacks at once need two threads
  executor.add_node(node);
  executor.spin();
  rclcpp::shutdown();
  return 0;
}
```
> In Humble, write `rmw_qos_profile_services_default` in place of `rclcpp::ServicesQoS()`.
@add ~/ros2_ws/src/cb_group_demo_cpp/CMakeLists.txt after find_package(std_srvs REQUIRED)
```cmake

add_executable(service_node src/service_node.cpp)
target_link_libraries(service_node PUBLIC rclcpp::rclcpp std_srvs::std_srvs)

add_executable(client_node src/client_node.cpp)
target_link_libraries(client_node PUBLIC rclcpp::rclcpp std_srvs::std_srvs)

install(TARGETS service_node client_node
  DESTINATION lib/${PROJECT_NAME})
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cb_group_demo_cpp
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 run cb_group_demo_cpp service_node
## See it fail
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run cb_group_demo_cpp client_node --ros-args -p separate:=false
@see No answer after three seconds
The service has answered. But nobody may take the answer: the timer is still waiting and holds the key to the group. Without the time limit of three seconds, it would wait forever.
## See it work
Stop it with Ctrl+C. The same program, with two groups:
@run 2 ros2 run cb_group_demo_cpp client_node
@see Received response
**What to remember:** if a callback waits for something, that something needs **another group** and **another thread**. One of the two alone is not enough.
