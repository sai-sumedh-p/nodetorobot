# bags-py
## What you will build
`ros2 bag record` writes down everything. Your own node can be cleverer, and record only what matters. Here it is the recorder of the official tutorial, and a program that reads the recording again.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 bag_recorder_nodes_py --dependencies rclpy rosbag2_py std_msgs
## The recorder
Three steps: open the bag, tell it which topics there will be, and write every message with its time. A bag stores bytes, so the message is *serialized* first.
@file ~/ros2_ws/src/bag_recorder_nodes_py/bag_recorder_nodes_py/simple_bag_recorder.py
```py
import rclpy
import rosbag2_py
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.serialization import serialize_message
from std_msgs.msg import String


class SimpleBagRecorder(Node):
    def __init__(self):
        super().__init__('simple_bag_recorder')
        self.writer = rosbag2_py.SequentialWriter()
        self.writer.open(
            rosbag2_py.StorageOptions(uri='my_bag', storage_id='mcap'),
            rosbag2_py.ConverterOptions('', ''))
        self.writer.create_topic(rosbag2_py.TopicMetadata(
            id=0,
            name='chatter',
            type='std_msgs/msg/String',
            serialization_format='cdr'))
        self.create_subscription(String, 'chatter', self.on_message, 10)
        self.get_logger().info('Recording into my_bag')

    def on_message(self, msg):
        self.writer.write(
            'chatter', serialize_message(msg), self.get_clock().now().nanoseconds)


def main():
    rclpy.init()
    node = SimpleBagRecorder()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        del node.writer  # closes the bag
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
The type has to fit exactly: this recorder hears `std_msgs/msg/String` and nothing else. In Lyrical, the talker from `demo_nodes_cpp` sends `example_interfaces/msg/String`, so it would record nothing.

> In Humble, leave out the line `id=0,`, and write `'sqlite3'` in place of `'mcap'`, here and in the reader.
## The reader
It needs no node and no topics. That is why it is fast: a recording of one hour is read in seconds.
@file ~/ros2_ws/src/bag_recorder_nodes_py/bag_recorder_nodes_py/simple_bag_reader.py
```py
import sys

import rosbag2_py
from rclpy.serialization import deserialize_message
from std_msgs.msg import String


def main():
    reader = rosbag2_py.SequentialReader()
    reader.open(
        rosbag2_py.StorageOptions(uri=sys.argv[1], storage_id='mcap'),
        rosbag2_py.ConverterOptions('', ''))
    count = 0
    while reader.has_next():
        topic, data, stamp = reader.read_next()
        msg = deserialize_message(data, String)
        count += 1
        print(f'{stamp / 1e9:.2f} {topic}: {msg.data}')
    print(f'{count} messages read')


if __name__ == '__main__':
    main()
```
@add ~/ros2_ws/src/bag_recorder_nodes_py/setup.py after 'console_scripts': [
```py
            'simple_bag_recorder = bag_recorder_nodes_py.simple_bag_recorder:main',
            'simple_bag_reader = bag_recorder_nodes_py.simple_bag_reader:main',
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select bag_recorder_nodes_py
@see 1 package finished
@run 1 source install/setup.bash
## Record
First somebody who talks, then the recorder. Let it run for about ten seconds.
@run 2 ros2 topic pub -r 2 /chatter std_msgs/msg/String "{data: 'Hello World'}"
@see publishing #1
@run 1 ros2 run bag_recorder_nodes_py simple_bag_recorder
@see Recording into my_bag
Stop it with Ctrl+C. Only then the bag is complete.
## Look into it
The bag is a folder in the place where you started the recorder. A second recording needs another name, or delete the first one with `rm -r my_bag`.
@run 1 ros2 bag info my_bag
@see Topic: chatter
@run 1 ros2 run bag_recorder_nodes_py simple_bag_reader my_bag
@see chatter: Hello World
@see messages read
## Play it to other nodes
Stop the sender in terminal 2 with Ctrl+C first. Then you hear only the recording.
@run 2 ros2 topic echo /chatter std_msgs/msg/String
@run 1 ros2 bag play my_bag

# bags-cpp
## What you will build
`ros2 bag record` writes down everything. Your own node can be cleverer, and record only what matters. Here it is the recorder of the official tutorial.
> This one needs a computer with ROS 2. The simulator on this site has recordings for Python, but not for C++.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 bag_recorder_nodes --dependencies rclcpp rosbag2_cpp std_msgs
## The recorder
In C++ it is short: open the bag, then write every message with its topic and its time.
@file ~/ros2_ws/src/bag_recorder_nodes/src/simple_bag_recorder.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "rosbag2_cpp/writer.hpp"
#include "std_msgs/msg/string.hpp"

class SimpleBagRecorder : public rclcpp::Node
{
public:
  SimpleBagRecorder() : Node("simple_bag_recorder")
  {
    writer_ = std::make_unique<rosbag2_cpp::Writer>();
    writer_->open("my_bag");
    subscription_ = create_subscription<std_msgs::msg::String>(
      "chatter", 10, [this](const std_msgs::msg::String & msg) {
        writer_->write(msg, "chatter", now());
      });
    RCLCPP_INFO(get_logger(), "Recording into my_bag");
  }

private:
  std::unique_ptr<rosbag2_cpp::Writer> writer_;
  rclcpp::Subscription<std_msgs::msg::String>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<SimpleBagRecorder>());
  rclcpp::shutdown();
  return 0;
}
```
@add ~/ros2_ws/src/bag_recorder_nodes/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_executable(simple_bag_recorder src/simple_bag_recorder.cpp)
target_link_libraries(simple_bag_recorder PUBLIC
  rclcpp::rclcpp rosbag2_cpp::rosbag2_cpp std_msgs::std_msgs)

install(TARGETS simple_bag_recorder
  DESTINATION lib/${PROJECT_NAME})
```
## Install, build, source
@real 1 cd ~/ros2_ws
@real 1 rosdep install --from-paths src --ignore-src -y
@real 1 colcon build --packages-select bag_recorder_nodes
@see 1 package finished
@real 1 source install/setup.bash
## Record
First somebody who talks, then the recorder. Let it run for about ten seconds.
@real 2 ros2 topic pub -r 2 /chatter std_msgs/msg/String "{data: 'Hello World'}"
@see publishing #1
@real 1 ros2 run bag_recorder_nodes simple_bag_recorder
@see Recording into my_bag
Stop it with Ctrl+C. Only then the bag is complete.
## Look into it, and play it
The bag is a folder in the place where you started the recorder. A second recording needs another name, or delete the first one with `rm -r my_bag`.
@real 1 ros2 bag info my_bag
@see Topic: chatter
Stop the sender in terminal 2 with Ctrl+C first. Then you hear only the recording.
@real 2 ros2 topic echo /chatter std_msgs/msg/String
@real 1 ros2 bag play my_bag
