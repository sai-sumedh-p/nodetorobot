# topics-py
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 py_pubsub --dependencies rclpy std_msgs
`--dependencies` writes `rclpy` and `std_msgs` into `package.xml` for you.
## The publisher
@file ~/ros2_ws/src/py_pubsub/py_pubsub/publisher_member_function.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import String


class MinimalPublisher(Node):
    def __init__(self):
        super().__init__('minimal_publisher')
        self.publisher = self.create_publisher(String, 'topic', 10)
        self.create_timer(0.5, self.on_timer)
        self.i = 0

    def on_timer(self):
        msg = String()
        msg.data = f'Hello World: {self.i}'
        self.publisher.publish(msg)
        self.get_logger().info(f'Publishing: "{msg.data}"')
        self.i += 1


def main():
    rclpy.init()
    node = MinimalPublisher()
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
## The subscriber
Topic and type must be exactly the same as in the publisher.
@file ~/ros2_ws/src/py_pubsub/py_pubsub/subscriber_member_function.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from std_msgs.msg import String


class MinimalSubscriber(Node):
    def __init__(self):
        super().__init__('minimal_subscriber')
        self.create_subscription(String, 'topic', self.on_message, 10)

    def on_message(self, msg):
        self.get_logger().info(f'I heard: "{msg.data}"')


def main():
    rclpy.init()
    node = MinimalSubscriber()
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
## Two lines in setup.py
They give your programs the names `talker` and `listener`. Mind the comma at the end of each line.
@add ~/ros2_ws/src/py_pubsub/setup.py after 'console_scripts': [
```py
            'talker = py_pubsub.publisher_member_function:main',
            'listener = py_pubsub.subscriber_member_function:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select py_pubsub
@see 1 package finished
@run 1 source install/setup.bash
## Run both
@run 1 ros2 run py_pubsub talker
@see Publishing: "Hello World: 0"
The second terminal has to know your workspace, too:
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run py_pubsub listener
@see I heard: "Hello World:
## Check it from outside
@run 3 ros2 topic list
@see /topic
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
@run 3 ros2 topic info /topic
@see Subscription count: 1
@run 3 ros2 topic hz /topic
@see average rate: 2

# topics-cpp
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 cpp_pubsub --dependencies rclcpp std_msgs
`--dependencies` writes both into `package.xml` and as `find_package` into `CMakeLists.txt`.
## The publisher
@file ~/ros2_ws/src/cpp_pubsub/src/publisher.cpp
```cpp
#include <chrono>
#include <memory>
#include <string>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;

class MinimalPublisher : public rclcpp::Node
{
public:
  MinimalPublisher() : Node("minimal_publisher")
  {
    publisher_ = create_publisher<std_msgs::msg::String>("topic", 10);
    timer_ = create_wall_timer(500ms, [this]() {
      std_msgs::msg::String msg;
      msg.data = "Hello World: " + std::to_string(count_++);
      RCLCPP_INFO(get_logger(), "Publishing: '%s'", msg.data.c_str());
      publisher_->publish(msg);
    });
  }

private:
  size_t count_ = 0;
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr publisher_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<MinimalPublisher>());
  rclcpp::shutdown();
  return 0;
}
```
## The subscriber
@file ~/ros2_ws/src/cpp_pubsub/src/subscriber.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

class MinimalSubscriber : public rclcpp::Node
{
public:
  MinimalSubscriber() : Node("minimal_subscriber")
  {
    subscription_ = create_subscription<std_msgs::msg::String>(
      "topic", 10, [this](const std_msgs::msg::String & msg) {
        RCLCPP_INFO(get_logger(), "I heard: '%s'", msg.data.c_str());
      });
  }

private:
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<MinimalSubscriber>());
  rclcpp::shutdown();
  return 0;
}
```
## Both programs in CMakeLists.txt
Make each program, link what it uses, install both. This goes below the `find_package` lines.
@add ~/ros2_ws/src/cpp_pubsub/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_executable(talker src/publisher.cpp)
target_link_libraries(talker PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

add_executable(listener src/subscriber.cpp)
target_link_libraries(listener PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

install(TARGETS talker listener
  DESTINATION lib/${PROJECT_NAME})
```
> In Humble and Jazzy you will see `ament_target_dependencies(talker rclcpp std_msgs)` in place of `target_link_libraries(...)`. It does the same.
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select cpp_pubsub
@see 1 package finished
@run 1 source install/setup.bash
## Run both
@run 1 ros2 run cpp_pubsub talker
@see Publishing: 'Hello World: 0'
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run cpp_pubsub listener
@see I heard: 'Hello World:
## Check it from outside
@run 3 ros2 topic list
@see /topic
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
@run 3 ros2 topic info /topic
@see Subscription count: 1
