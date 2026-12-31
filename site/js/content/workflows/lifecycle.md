# lifecycle-py
## Workspace and package
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 lifecycle_example_py --dependencies rclpy std_msgs
## The node
It is the talker again. But it opens its topic in `configure`, and speaks only after `activate`.
@file ~/ros2_ws/src/lifecycle_example_py/lifecycle_example_py/lifecycle_talker.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.lifecycle import Node, TransitionCallbackReturn
from std_msgs.msg import String


class LifecycleTalker(Node):
    def __init__(self):
        super().__init__('lc_talker')
        self.publisher = None
        self.timer = None
        self.count = 0

    def on_configure(self, state):
        self.publisher = self.create_lifecycle_publisher(String, 'lifecycle_chatter', 10)
        self.timer = self.create_timer(1.0, self.on_timer)
        self.get_logger().info('on_configure() is called.')
        return TransitionCallbackReturn.SUCCESS

    def on_activate(self, state):
        self.get_logger().info('on_activate() is called.')
        return super().on_activate(state)

    def on_deactivate(self, state):
        self.get_logger().info('on_deactivate() is called.')
        return super().on_deactivate(state)

    def on_cleanup(self, state):
        self.destroy_timer(self.timer)
        self.destroy_publisher(self.publisher)
        self.get_logger().info('on_cleanup() is called.')
        return TransitionCallbackReturn.SUCCESS

    def on_timer(self):
        if not self.publisher.is_activated:
            return
        self.count += 1
        msg = String(data=f'Lifecycle HelloWorld #{self.count}')
        self.publisher.publish(msg)
        self.get_logger().info(f'Publishing: {msg.data}')


def main():
    rclpy.init()
    node = LifecycleTalker()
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
@add ~/ros2_ws/src/lifecycle_example_py/setup.py after 'console_scripts': [
```py
            'lifecycle_talker = lifecycle_example_py.lifecycle_talker:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select lifecycle_example_py
@see 1 package finished
@run 1 source install/setup.bash
## Lead it through its states
It starts, and says nothing. That is right.
@run 1 ros2 run lifecycle_example_py lifecycle_talker
@run 2 ros2 lifecycle get /lc_talker
@see unconfigured
Does it say `Node not found`? Ask again. The first `ros2` command starts a small helper that needs a moment.
@run 2 ros2 lifecycle set /lc_talker configure
@see Transitioning successful
@run 2 ros2 lifecycle set /lc_talker activate
@see Transitioning successful
Now the first terminal speaks, and others can hear it:
@run 2 ros2 topic echo /lifecycle_chatter --once
@see Lifecycle HelloWorld #
@run 2 ros2 lifecycle set /lc_talker deactivate
@see Transitioning successful

# lifecycle-cpp
## Workspace and package
Managed nodes have a library of their own: `rclcpp_lifecycle`.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 lifecycle_example_cpp --dependencies rclcpp rclcpp_lifecycle std_msgs
## The node
It is the talker again. But it opens its topic in `configure`, and speaks only after `activate`.
@file ~/ros2_ws/src/lifecycle_example_cpp/src/lifecycle_talker.cpp
```cpp
#include <chrono>
#include <memory>
#include <string>

#include "rclcpp/rclcpp.hpp"
#include "rclcpp_lifecycle/lifecycle_node.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;
using Result = rclcpp_lifecycle::node_interfaces::LifecycleNodeInterface::CallbackReturn;

class LifecycleTalker : public rclcpp_lifecycle::LifecycleNode
{
public:
  LifecycleTalker() : LifecycleNode("lc_talker") {}

  Result on_configure(const rclcpp_lifecycle::State &) override
  {
    publisher_ = create_publisher<std_msgs::msg::String>("lifecycle_chatter", 10);
    timer_ = create_wall_timer(1s, [this]() { on_timer(); });
    RCLCPP_INFO(get_logger(), "on_configure() is called.");
    return Result::SUCCESS;
  }

  Result on_activate(const rclcpp_lifecycle::State & state) override
  {
    RCLCPP_INFO(get_logger(), "on_activate() is called.");
    return LifecycleNode::on_activate(state);  // switches the publisher on
  }

  Result on_deactivate(const rclcpp_lifecycle::State & state) override
  {
    RCLCPP_INFO(get_logger(), "on_deactivate() is called.");
    return LifecycleNode::on_deactivate(state);
  }

  Result on_cleanup(const rclcpp_lifecycle::State &) override
  {
    timer_.reset();
    publisher_.reset();
    RCLCPP_INFO(get_logger(), "on_cleanup() is called.");
    return Result::SUCCESS;
  }

private:
  void on_timer()
  {
    if (!publisher_->is_activated()) {
      return;
    }
    std_msgs::msg::String msg;
    msg.data = "Lifecycle HelloWorld #" + std::to_string(++count_);
    RCLCPP_INFO(get_logger(), "Publishing: %s", msg.data.c_str());
    publisher_->publish(msg);
  }

  int count_ = 0;
  rclcpp_lifecycle::LifecyclePublisher<std_msgs::msg::String>::SharedPtr publisher_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<LifecycleTalker>();
  rclcpp::spin(node->get_node_base_interface());
  rclcpp::shutdown();
  return 0;
}
```
Look at `main`: a managed node is handed to `spin` with `get_node_base_interface()`.
@add ~/ros2_ws/src/lifecycle_example_cpp/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_executable(lifecycle_talker src/lifecycle_talker.cpp)
target_link_libraries(lifecycle_talker PUBLIC
  rclcpp::rclcpp rclcpp_lifecycle::rclcpp_lifecycle std_msgs::std_msgs)

install(TARGETS lifecycle_talker
  DESTINATION lib/${PROJECT_NAME})
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select lifecycle_example_cpp
@see 1 package finished
@run 1 source install/setup.bash
## Lead it through its states
It starts, and says nothing. That is right.
@run 1 ros2 run lifecycle_example_cpp lifecycle_talker
@run 2 ros2 lifecycle get /lc_talker
@see unconfigured
Does it say `Node not found`? Ask again. The first `ros2` command starts a small helper that needs a moment.
@run 2 ros2 lifecycle set /lc_talker configure
@see Transitioning successful
@run 2 ros2 lifecycle set /lc_talker activate
@see Transitioning successful
Now the first terminal speaks, and others can hear it:
@run 2 ros2 topic echo /lifecycle_chatter --once
@see Lifecycle HelloWorld #
@run 2 ros2 lifecycle set /lc_talker deactivate
@see Transitioning successful
