# services-py
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 py_srvcli --dependencies rclpy example_interfaces
`example_interfaces` has the finished type `AddTwoInts`. Look at it: two numbers in, one out.
@run 1 ros2 interface show example_interfaces/srv/AddTwoInts
@see int64 sum
## The server
The callback gets the request and an empty response. Fill in the response, and **return it**.
@file ~/ros2_ws/src/py_srvcli/py_srvcli/service_member_function.py
```py
import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class MinimalService(Node):
    def __init__(self):
        super().__init__('minimal_service')
        self.create_service(AddTwoInts, 'add_two_ints', self.on_request)

    def on_request(self, request, response):
        response.sum = request.a + request.b
        self.get_logger().info(f'Incoming request: a: {request.a} b: {request.b}')
        return response


def main():
    rclpy.init()
    node = MinimalService()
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
## The client
Four things in this order: wait for the server, fill in the request, send it, wait for the answer.
@file ~/ros2_ws/src/py_srvcli/py_srvcli/client_member_function.py
```py
import sys

import rclpy
from example_interfaces.srv import AddTwoInts
from rclpy.node import Node


class MinimalClient(Node):
    def __init__(self):
        super().__init__('minimal_client')
        self.client = self.create_client(AddTwoInts, 'add_two_ints')
        while not self.client.wait_for_service(timeout_sec=1.0):
            self.get_logger().info('service not available, waiting again...')

    def ask(self, a, b):
        request = AddTwoInts.Request()
        request.a = a
        request.b = b
        future = self.client.call_async(request)
        rclpy.spin_until_future_complete(self, future)
        return future.result()


def main():
    rclpy.init()
    node = MinimalClient()
    a, b = int(sys.argv[1]), int(sys.argv[2])
    response = node.ask(a, b)
    node.get_logger().info(f'Result of add_two_ints: {a} + {b} = {response.sum}')
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
```
## Two lines in setup.py
@add ~/ros2_ws/src/py_srvcli/setup.py after 'console_scripts': [
```py
            'service = py_srvcli.service_member_function:main',
            'client = py_srvcli.client_member_function:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select py_srvcli
@see 1 package finished
@run 1 source install/setup.bash
## Run it
The server first. It says nothing until somebody asks.
@run 1 ros2 run py_srvcli service
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run py_srvcli client 2 3
@see Result of add_two_ints: 2 + 3 = 5
## Check it from outside
You can test a server without writing a client:
@run 2 ros2 service list -t
@see /add_two_ints [example_interfaces/srv/AddTwoInts]
@run 2 ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 41, b: 1}"
@see sum=42

# services-cpp
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 cpp_srvcli --dependencies rclcpp example_interfaces
`example_interfaces` has the finished type `AddTwoInts`. Look at it: two numbers in, one out.
@run 1 ros2 interface show example_interfaces/srv/AddTwoInts
@see int64 sum
## The server
The name of the header comes from the type: `AddTwoInts` becomes `add_two_ints.hpp`.
@file ~/ros2_ws/src/cpp_srvcli/src/add_two_ints_server.cpp
```cpp
#include <memory>

#include "example_interfaces/srv/add_two_ints.hpp"
#include "rclcpp/rclcpp.hpp"

using example_interfaces::srv::AddTwoInts;

class MinimalService : public rclcpp::Node
{
public:
  MinimalService() : Node("minimal_service")
  {
    service_ = create_service<AddTwoInts>(
      "add_two_ints",
      [this](const AddTwoInts::Request::SharedPtr request, AddTwoInts::Response::SharedPtr response) {
        response->sum = request->a + request->b;
        RCLCPP_INFO(get_logger(), "Incoming request: a: %ld b: %ld",
          static_cast<long>(request->a), static_cast<long>(request->b));
      });
  }

private:
  rclcpp::Service<AddTwoInts>::SharedPtr service_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<MinimalService>());
  rclcpp::shutdown();
  return 0;
}
```
## The client
@file ~/ros2_ws/src/cpp_srvcli/src/add_two_ints_client.cpp
```cpp
#include <chrono>
#include <cstdlib>
#include <memory>

#include "example_interfaces/srv/add_two_ints.hpp"
#include "rclcpp/rclcpp.hpp"

using example_interfaces::srv::AddTwoInts;
using namespace std::chrono_literals;

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  if (argc != 3) {
    RCLCPP_ERROR(rclcpp::get_logger("minimal_client"), "usage: client A B");
    return 1;
  }
  auto node = std::make_shared<rclcpp::Node>("minimal_client");
  auto client = node->create_client<AddTwoInts>("add_two_ints");
  while (!client->wait_for_service(1s)) {
    if (!rclcpp::ok()) {
      return 1;  // somebody pressed Ctrl+C
    }
    RCLCPP_INFO(node->get_logger(), "service not available, waiting again...");
  }

  auto request = std::make_shared<AddTwoInts::Request>();
  request->a = std::atoll(argv[1]);
  request->b = std::atoll(argv[2]);
  auto future = client->async_send_request(request);

  if (rclcpp::spin_until_future_complete(node, future) == rclcpp::FutureReturnCode::SUCCESS) {
    RCLCPP_INFO(node->get_logger(), "Result of add_two_ints: %s + %s = %ld",
      argv[1], argv[2], static_cast<long>(future.get()->sum));
  } else {
    RCLCPP_ERROR(node->get_logger(), "the service did not answer");
  }
  rclcpp::shutdown();
  return 0;
}
```
## Both programs in CMakeLists.txt
This goes below the `find_package` lines.
@add ~/ros2_ws/src/cpp_srvcli/CMakeLists.txt after find_package(example_interfaces REQUIRED)
```cmake

add_executable(server src/add_two_ints_server.cpp)
target_link_libraries(server PUBLIC rclcpp::rclcpp example_interfaces::example_interfaces)

add_executable(client src/add_two_ints_client.cpp)
target_link_libraries(client PUBLIC rclcpp::rclcpp example_interfaces::example_interfaces)

install(TARGETS server client
  DESTINATION lib/${PROJECT_NAME})
```
> In Humble and Jazzy you will see `ament_target_dependencies(server rclcpp example_interfaces)` in place of `target_link_libraries(...)`. It does the same.
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cpp_srvcli
@see 1 package finished
@run 1 source install/setup.bash
## Run it
The server first. It says nothing until somebody asks.
@run 1 ros2 run cpp_srvcli server
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run cpp_srvcli client 2 3
@see Result of add_two_ints: 2 + 3 = 5
## Check it from outside
You can test a server without writing a client:
@run 2 ros2 service list -t
@see /add_two_ints [example_interfaces/srv/AddTwoInts]
@run 2 ros2 service call /add_two_ints example_interfaces/srv/AddTwoInts "{a: 41, b: 1}"
@see sum=42
