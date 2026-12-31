# qos-py
## What you will build
One node sends a sensor reading, again and again, and a status, only once. The other one listens. First they do not understand each other, then you change one word.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 qos_demo_py --dependencies rclpy std_msgs
## The sender
The reading uses the ready-made sensor profile, which is **best effort**. The status is kept for latecomers: **transient local**.
@file ~/ros2_ws/src/qos_demo_py/qos_demo_py/sensor.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import Float32, String


class Sensor(Node):
    def __init__(self):
        super().__init__('sensor')
        self.reading = self.create_publisher(Float32, 'reading', qos_profile_sensor_data)
        self.create_timer(0.5, self.on_timer)

        keep_last = QoSProfile(
            depth=1,
            reliability=ReliabilityPolicy.RELIABLE,
            durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.status = self.create_publisher(String, 'status', keep_last)
        self.status.publish(String(data='sensor is calibrated'))
        self.get_logger().info('Status sent, once')

    def on_timer(self):
        self.reading.publish(Float32(data=21.5))


def main():
    rclpy.init()
    node = Sensor()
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
## The listener
A parameter chooses what it asks for.
@file ~/ros2_ws/src/qos_demo_py/qos_demo_py/listener.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy
from std_msgs.msg import Float32, String


class Listener(Node):
    def __init__(self):
        super().__init__('qos_listener')
        reliable = self.declare_parameter('reliable', False).value
        wish = QoSProfile(
            depth=5,
            reliability=ReliabilityPolicy.RELIABLE if reliable
            else ReliabilityPolicy.BEST_EFFORT)
        self.create_subscription(Float32, 'reading', self.on_reading, wish)

        keep_last = QoSProfile(
            depth=1,
            reliability=ReliabilityPolicy.RELIABLE,
            durability=DurabilityPolicy.TRANSIENT_LOCAL)
        self.create_subscription(String, 'status', self.on_status, keep_last)

    def on_reading(self, msg):
        self.get_logger().info(f'Reading: {msg.data}')

    def on_status(self, msg):
        self.get_logger().info(f'Status: {msg.data}')


def main():
    rclpy.init()
    node = Listener()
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
@add ~/ros2_ws/src/qos_demo_py/setup.py after 'console_scripts': [
```py
            'sensor = qos_demo_py.sensor:main',
            'listener = qos_demo_py.listener:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select qos_demo_py
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 run qos_demo_py sensor
@see Status sent, once
## Ask for too much
The listener wants every reading, guaranteed. The sensor does not promise that.
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run qos_demo_py listener --ros-args -p reliable:=true
@see incompatible QoS
@see Status: sensor is calibrated
No reading arrives, only a warning. But the status does arrive, although it was sent long before: that is `TRANSIENT_LOCAL`.
## Ask for what there is
Stop it with Ctrl+C, and ask for less:
@run 2 ros2 run qos_demo_py listener
@see Reading: 21.5
## Find it on a robot you do not know
This shows what each side offers and wants. Compare the lines `Reliability` and `Durability`.
@run 3 ros2 topic info /reading --verbose
@see BEST_EFFORT

# qos-cpp
## What you will build
One node sends a sensor reading, again and again, and a status, only once. The other one listens. First they do not understand each other, then you change one word.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 qos_demo_cpp --dependencies rclcpp std_msgs
## The sender
The reading uses the ready-made sensor profile, which is **best effort**. The status is kept for latecomers: **transient local**.
@file ~/ros2_ws/src/qos_demo_cpp/src/sensor.cpp
```cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/float32.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;

class Sensor : public rclcpp::Node
{
public:
  Sensor() : Node("sensor")
  {
    reading_ = create_publisher<std_msgs::msg::Float32>("reading", rclcpp::SensorDataQoS());
    timer_ = create_wall_timer(500ms, [this]() {
      std_msgs::msg::Float32 msg;
      msg.data = 21.5f;
      reading_->publish(msg);
    });

    status_ = create_publisher<std_msgs::msg::String>(
      "status", rclcpp::QoS(1).reliable().transient_local());
    std_msgs::msg::String status;
    status.data = "sensor is calibrated";
    status_->publish(status);
    RCLCPP_INFO(get_logger(), "Status sent, once");
  }

private:
  rclcpp::Publisher<std_msgs::msg::Float32>::SharedPtr reading_;
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr status_;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Sensor>());
  rclcpp::shutdown();
  return 0;
}
```
## The listener
A parameter chooses what it asks for.
@file ~/ros2_ws/src/qos_demo_cpp/src/listener.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/float32.hpp"
#include "std_msgs/msg/string.hpp"

class Listener : public rclcpp::Node
{
public:
  Listener() : Node("qos_listener")
  {
    rclcpp::QoS wish(5);
    if (declare_parameter("reliable", false)) {
      wish.reliable();
    } else {
      wish.best_effort();
    }
    reading_ = create_subscription<std_msgs::msg::Float32>(
      "reading", wish, [this](const std_msgs::msg::Float32 & msg) {
        RCLCPP_INFO(get_logger(), "Reading: %.1f", msg.data);
      });
    status_ = create_subscription<std_msgs::msg::String>(
      "status", rclcpp::QoS(1).reliable().transient_local(),
      [this](const std_msgs::msg::String & msg) {
        RCLCPP_INFO(get_logger(), "Status: %s", msg.data.c_str());
      });
  }

private:
  rclcpp::Subscription<std_msgs::msg::Float32>::SharedPtr reading_;
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr status_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Listener>());
  rclcpp::shutdown();
  return 0;
}
```
@add ~/ros2_ws/src/qos_demo_cpp/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_executable(sensor src/sensor.cpp)
target_link_libraries(sensor PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

add_executable(listener src/listener.cpp)
target_link_libraries(listener PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

install(TARGETS sensor listener
  DESTINATION lib/${PROJECT_NAME})
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select qos_demo_cpp
@see 1 package finished
@run 1 source install/setup.bash
@run 1 ros2 run qos_demo_cpp sensor
@see Status sent, once
## Ask for too much
The listener wants every reading, guaranteed. The sensor does not promise that.
@run 2 source ~/ros2_ws/install/setup.bash
@run 2 ros2 run qos_demo_cpp listener --ros-args -p reliable:=true
@see incompatible QoS
@see Status: sensor is calibrated
No reading arrives, only a warning. But the status does arrive, although it was sent long before: that is `transient_local`.
## Ask for what there is
Stop it with Ctrl+C, and ask for less:
@run 2 ros2 run qos_demo_cpp listener
@see Reading: 21.5
## Find it on a robot you do not know
This shows what each side offers and wants. Compare the lines `Reliability` and `Durability`.
@run 3 ros2 topic info /reading --verbose
@see BEST_EFFORT
