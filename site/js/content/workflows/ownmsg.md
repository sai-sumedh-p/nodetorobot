# ownmsg-py
## A package only for the type
Types of your own are **always** built with CMake, even if all your nodes are in Python. So they get a package of their own.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 tutorial_interfaces --dependencies geometry_msgs
@run 1 mkdir tutorial_interfaces/msg
## Write the .msg files
One line for each field: first the kind, then the name. The first one has a single number.
@file ~/ros2_ws/src/tutorial_interfaces/msg/Num.msg
```
int64 num
```
The second one has another message inside, a `Point` from `geometry_msgs`. That is why the package depends on it.
@file ~/ros2_ws/src/tutorial_interfaces/msg/Sphere.msg
```
geometry_msgs/Point center
float64 radius
```
## CMakeLists.txt: turn them into code
Above `ament_package()`. After `DEPENDENCIES` comes every package whose types you use inside yours.
@add ~/ros2_ws/src/tutorial_interfaces/CMakeLists.txt after find_package(geometry_msgs REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/Num.msg"
  "msg/Sphere.msg"
  DEPENDENCIES geometry_msgs
)
```
## package.xml: three lines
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
@run 1 ros2 interface show tutorial_interfaces/msg/Sphere
@see float64 radius
You can already send one every second, without any node. Stop it with Ctrl+C.
@run 1 ros2 topic pub -r 1 /ball tutorial_interfaces/msg/Sphere "{center: {x: 1.0, y: 2.0, z: 0.0}, radius: 0.5}"
@see publishing #1
## A second package, for the nodes
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 num_py --dependencies rclpy tutorial_interfaces
@file ~/ros2_ws/src/num_py/num_py/talker.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from tutorial_interfaces.msg import Num


class NumTalker(Node):
    def __init__(self):
        super().__init__('num_talker')
        self.publisher = self.create_publisher(Num, 'num', 10)
        self.create_timer(0.5, self.on_timer)
        self.i = 0

    def on_timer(self):
        msg = Num()
        msg.num = self.i
        self.publisher.publish(msg)
        self.get_logger().info(f'Publishing: {msg.num}')
        self.i += 1


def main():
    rclpy.init()
    node = NumTalker()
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
@file ~/ros2_ws/src/num_py/num_py/listener.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from tutorial_interfaces.msg import Num


class NumListener(Node):
    def __init__(self):
        super().__init__('num_listener')
        self.create_subscription(Num, 'num', self.on_message, 10)

    def on_message(self, msg):
        self.get_logger().info(f'I heard: {msg.num}')


def main():
    rclpy.init()
    node = NumListener()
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
@add ~/ros2_ws/src/num_py/setup.py after 'console_scripts': [
```py
            'talker = num_py.talker:main',
            'listener = num_py.listener:main',
```
## Build and run
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to num_py
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run num_py talker
@see Publishing: 0
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run num_py listener
@see I heard:
## If something goes wrong
- **`The message type 'tutorial_interfaces/msg/Num' is invalid`**: this terminal does not know your workspace yet. `source ~/ros2_ws/install/setup.bash`, in **every** terminal.
- **You changed a `.msg` file:** build again, source again, and start all nodes again that use it.

# ownmsg-cpp
## A package only for the type
Types of your own get a package of their own. Then other packages, and other people, can use them without your nodes.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 tutorial_interfaces --dependencies geometry_msgs
@run 1 mkdir tutorial_interfaces/msg
## Write the .msg files
One line for each field: first the kind, then the name. The first one has a single number.
@file ~/ros2_ws/src/tutorial_interfaces/msg/Num.msg
```
int64 num
```
The second one has another message inside, a `Point` from `geometry_msgs`. That is why the package depends on it.
@file ~/ros2_ws/src/tutorial_interfaces/msg/Sphere.msg
```
geometry_msgs/Point center
float64 radius
```
## CMakeLists.txt: turn them into code
Above `ament_package()`. After `DEPENDENCIES` comes every package whose types you use inside yours.
@add ~/ros2_ws/src/tutorial_interfaces/CMakeLists.txt after find_package(geometry_msgs REQUIRED)
```cmake
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/Num.msg"
  "msg/Sphere.msg"
  DEPENDENCIES geometry_msgs
)
```
## package.xml: three lines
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
@run 1 ros2 interface show tutorial_interfaces/msg/Sphere
@see float64 radius
## A second package, for the nodes
The type `Num` is in the header `num.hpp`. A name with several capitals gets underscores: `AddressBook` becomes `address_book.hpp`.
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 num_cpp --dependencies rclcpp tutorial_interfaces
@file ~/ros2_ws/src/num_cpp/src/talker.cpp
```cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "tutorial_interfaces/msg/num.hpp"

using namespace std::chrono_literals;

class NumTalker : public rclcpp::Node
{
public:
  NumTalker() : Node("num_talker")
  {
    publisher_ = create_publisher<tutorial_interfaces::msg::Num>("num", 10);
    timer_ = create_wall_timer(500ms, [this]() {
      tutorial_interfaces::msg::Num msg;
      msg.num = i_++;
      RCLCPP_INFO_STREAM(get_logger(), "Publishing: " << msg.num);
      publisher_->publish(msg);
    });
  }

private:
  int64_t i_ = 0;
  rclcpp::Publisher<tutorial_interfaces::msg::Num>::SharedPtr publisher_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<NumTalker>());
  rclcpp::shutdown();
  return 0;
}
```
@file ~/ros2_ws/src/num_cpp/src/listener.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "tutorial_interfaces/msg/num.hpp"

class NumListener : public rclcpp::Node
{
public:
  NumListener() : Node("num_listener")
  {
    subscription_ = create_subscription<tutorial_interfaces::msg::Num>(
      "num", 10, [this](const tutorial_interfaces::msg::Num & msg) {
        RCLCPP_INFO_STREAM(get_logger(), "I heard: " << msg.num);
      });
  }

private:
  rclcpp::Subscription<tutorial_interfaces::msg::Num>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<NumListener>());
  rclcpp::shutdown();
  return 0;
}
```
@add ~/ros2_ws/src/num_cpp/CMakeLists.txt after find_package(tutorial_interfaces REQUIRED)
```cmake

add_executable(talker src/talker.cpp)
target_link_libraries(talker PUBLIC rclcpp::rclcpp tutorial_interfaces::tutorial_interfaces)

add_executable(listener src/listener.cpp)
target_link_libraries(listener PUBLIC rclcpp::rclcpp tutorial_interfaces::tutorial_interfaces)

install(TARGETS talker listener
  DESTINATION lib/${PROJECT_NAME})
```
## Build and run
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-up-to num_cpp
@see 2 packages finished
@run 1 source install/setup.bash
@run 1 ros2 run num_cpp talker
@see Publishing: 0
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run num_cpp listener
@see I heard:
## If something goes wrong
- **`num.hpp: No such file or directory`** (or `file not found`): the package is missing in `find_package` or in `target_link_libraries`.
- **You changed a `.msg` file:** build again, source again, and start all nodes again that use it.
