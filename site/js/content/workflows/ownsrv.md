# ownsrv-py
## A package only for the type
Types of your own are **always** built with CMake, even if all your nodes are in Python. So they get a package of their own.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 tutorial_interfaces
@run 1 mkdir tutorial_interfaces/srv
## Write the .srv file
Above the three dashes is the request, below them the response. The name of the file is the name of the type, and it begins with a capital letter.
@file ~/ros2_ws/src/tutorial_interfaces/srv/AddThreeInts.srv
```
int64 a
int64 b
int64 c
---
int64 sum
```
## CMakeLists.txt: turn it into code
These lines make Python and C++ code out of your file. They must be **above** `ament_package()`.
@add ~/ros2_ws/src/tutorial_interfaces/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/AddThreeInts.srv"
)
```
## package.xml: three lines
What builds the code, what it needs while running, and the group to which all such packages belong. If the third line is missing, the build stops with an error.
@add ~/ros2_ws/src/tutorial_interfaces/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>
```
## Build it, and ask ROS about it
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-select tutorial_interfaces
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 interface show tutorial_interfaces/srv/AddThreeInts
@see int64 c
If you see your fields, the hard part is done.
## A second package, for the nodes
`tutorial_interfaces` is now a dependency like any other.
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 add_three_py --dependencies rclpy tutorial_interfaces
## The server
@file ~/ros2_ws/src/add_three_py/add_three_py/server.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from tutorial_interfaces.srv import AddThreeInts


class AddThreeServer(Node):
    def __init__(self):
        super().__init__('add_three_ints_server')
        self.create_service(AddThreeInts, 'add_three_ints', self.on_request)

    def on_request(self, request, response):
        response.sum = request.a + request.b + request.c
        self.get_logger().info(f'Incoming request: {request.a} {request.b} {request.c}')
        return response


def main():
    rclpy.init()
    node = AddThreeServer()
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
@file ~/ros2_ws/src/add_three_py/add_three_py/client.py
```py
import sys

import rclpy
from tutorial_interfaces.srv import AddThreeInts


def main():
    rclpy.init()
    node = rclpy.create_node('add_three_ints_client')
    client = node.create_client(AddThreeInts, 'add_three_ints')
    while not client.wait_for_service(timeout_sec=1.0):
        node.get_logger().info('service not available, waiting again...')

    a, b, c = (int(x) for x in sys.argv[1:4])
    future = client.call_async(AddThreeInts.Request(a=a, b=b, c=c))
    rclpy.spin_until_future_complete(node, future)
    node.get_logger().info(f'{a} + {b} + {c} = {future.result().sum}')
    node.destroy_node()
    rclpy.shutdown()


if __name__ == '__main__':
    main()
```
## Two lines in setup.py
@add ~/ros2_ws/src/add_three_py/setup.py after 'console_scripts': [
```py
            'server = add_three_py.server:main',
            'client = add_three_py.client:main',
```
## Build and run
`--packages-up-to` builds the package and everything of yours that it needs, in the right order.
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to add_three_py
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run add_three_py server
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run add_three_py client 2 3 4
@see 2 + 3 + 4 = 9
@run 2 ros2 service call /add_three_ints tutorial_interfaces/srv/AddThreeInts "{a: 1, b: 2, c: 3}"
@see sum=6
## If something goes wrong
- **`Unknown package 'tutorial_interfaces'`** or **`The passed service type is invalid`**: this terminal does not know your workspace yet. `source ~/ros2_ws/install/setup.bash`, in **every** terminal.
- **`No module named 'tutorial_interfaces'`** in Python: the same, or the package was not built.
- **You changed the `.srv` file:** build again, source again, and start all nodes again that use it.

# ownsrv-cpp
## A package only for the type
Types of your own get a package of their own. Then other packages, and other people, can use them without your nodes.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 tutorial_interfaces
@run 1 mkdir tutorial_interfaces/srv
## Write the .srv file
Above the three dashes is the request, below them the response. The name of the file is the name of the type, and it begins with a capital letter.
@file ~/ros2_ws/src/tutorial_interfaces/srv/AddThreeInts.srv
```
int64 a
int64 b
int64 c
---
int64 sum
```
## CMakeLists.txt: turn it into code
These lines make C++ and Python code out of your file. They must be **above** `ament_package()`.
@add ~/ros2_ws/src/tutorial_interfaces/CMakeLists.txt after find_package(ament_cmake REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "srv/AddThreeInts.srv"
)
```
## package.xml: three lines
What builds the code, what it needs while running, and the group to which all such packages belong. If the third line is missing, the build stops with an error.
@add ~/ros2_ws/src/tutorial_interfaces/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <buildtool_depend>rosidl_default_generators</buildtool_depend>
  <exec_depend>rosidl_default_runtime</exec_depend>
  <member_of_group>rosidl_interface_packages</member_of_group>
```
## Build it, and ask ROS about it
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-select tutorial_interfaces
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 interface show tutorial_interfaces/srv/AddThreeInts
@see int64 c
If you see your fields, the hard part is done.
## A second package, for the nodes
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 add_three_cpp --dependencies rclcpp tutorial_interfaces
## The server
Your type has become a header: `AddThreeInts.srv` is now `add_three_ints.hpp`.
@file ~/ros2_ws/src/add_three_cpp/src/server.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "tutorial_interfaces/srv/add_three_ints.hpp"

using tutorial_interfaces::srv::AddThreeInts;

class AddThreeServer : public rclcpp::Node
{
public:
  AddThreeServer() : Node("add_three_ints_server")
  {
    service_ = create_service<AddThreeInts>(
      "add_three_ints",
      [this](const AddThreeInts::Request::SharedPtr request, AddThreeInts::Response::SharedPtr response) {
        response->sum = request->a + request->b + request->c;
        RCLCPP_INFO(get_logger(), "Incoming request");
      });
  }

private:
  rclcpp::Service<AddThreeInts>::SharedPtr service_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<AddThreeServer>());
  rclcpp::shutdown();
  return 0;
}
```
## The client
@file ~/ros2_ws/src/add_three_cpp/src/client.cpp
```cpp
#include <chrono>
#include <cstdlib>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "tutorial_interfaces/srv/add_three_ints.hpp"

using tutorial_interfaces::srv::AddThreeInts;
using namespace std::chrono_literals;

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  if (argc != 4) {
    RCLCPP_ERROR(rclcpp::get_logger("add_three_ints_client"), "usage: client A B C");
    return 1;
  }
  auto node = std::make_shared<rclcpp::Node>("add_three_ints_client");
  auto client = node->create_client<AddThreeInts>("add_three_ints");
  while (!client->wait_for_service(1s)) {
    if (!rclcpp::ok()) {
      return 1;
    }
    RCLCPP_INFO(node->get_logger(), "service not available, waiting again...");
  }

  auto request = std::make_shared<AddThreeInts::Request>();
  request->a = std::atoll(argv[1]);
  request->b = std::atoll(argv[2]);
  request->c = std::atoll(argv[3]);
  auto future = client->async_send_request(request);
  if (rclcpp::spin_until_future_complete(node, future) == rclcpp::FutureReturnCode::SUCCESS) {
    RCLCPP_INFO(node->get_logger(), "%s + %s + %s = %ld",
      argv[1], argv[2], argv[3], static_cast<long>(future.get()->sum));
  }
  rclcpp::shutdown();
  return 0;
}
```
## Both programs in CMakeLists.txt
@add ~/ros2_ws/src/add_three_cpp/CMakeLists.txt after find_package(tutorial_interfaces REQUIRED)
```cmake

add_executable(server src/server.cpp)
target_link_libraries(server PUBLIC rclcpp::rclcpp tutorial_interfaces::tutorial_interfaces)

add_executable(client src/client.cpp)
target_link_libraries(client PUBLIC rclcpp::rclcpp tutorial_interfaces::tutorial_interfaces)

install(TARGETS server client
  DESTINATION lib/${PROJECT_NAME})
```
> In Humble and Jazzy you will see `ament_target_dependencies(server rclcpp tutorial_interfaces)` in place of `target_link_libraries(...)`. It does the same.
## Build and run
`--packages-up-to` builds the package and everything of yours that it needs, in the right order.
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to add_three_cpp
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run add_three_cpp server
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run add_three_cpp client 2 3 4
@see 2 + 3 + 4 = 9
@run 2 ros2 service call /add_three_ints tutorial_interfaces/srv/AddThreeInts "{a: 1, b: 2, c: 3}"
@see sum=6
## If something goes wrong
- **`add_three_ints.hpp: No such file or directory`** (or `file not found`): `find_package(tutorial_interfaces REQUIRED)` or the name in `target_link_libraries` is missing.
- **`The passed service type is invalid`**: this terminal does not know your workspace yet. `source ~/ros2_ws/install/setup.bash`, in **every** terminal.
- **You changed the `.srv` file:** build again, source again, and start all nodes again that use it.
