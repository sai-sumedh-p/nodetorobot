# cameras-py
## What you will build
A node that takes every picture of a camera, finds the edges in it with **OpenCV**, and sends the result on. You need no camera: ROS brings a test picture along, with flying hamburgers.
> OpenCV needs a computer with ROS 2. In the simulator on this site, use the small camera further up on this page.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 opencv_demo_py --dependencies rclpy sensor_msgs cv_bridge
## The node
`cv_bridge` turns a ROS message into an OpenCV picture, and back. In between, it is ordinary OpenCV.
@file ~/ros2_ws/src/opencv_demo_py/opencv_demo_py/edge_detector.py
```py
import cv2
import rclpy
from cv_bridge import CvBridge
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image


class EdgeDetector(Node):
    def __init__(self):
        super().__init__('edge_detector')
        self.bridge = CvBridge()
        self.publisher = self.create_publisher(Image, 'edges', 10)
        self.create_subscription(Image, 'image', self.on_image, qos_profile_sensor_data)

    def on_image(self, msg):
        picture = self.bridge.imgmsg_to_cv2(msg, desired_encoding='bgr8')
        gray = cv2.cvtColor(picture, cv2.COLOR_BGR2GRAY)
        edges = cv2.Canny(gray, 80, 160)

        out = self.bridge.cv2_to_imgmsg(edges, encoding='mono8')
        out.header = msg.header  # when and where the picture was taken
        self.publisher.publish(out)
        self.get_logger().info(
            f'Edges found in a picture of {msg.width} x {msg.height}', throttle_duration_sec=1.0)


def main():
    rclpy.init()
    node = EdgeDetector()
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
## setup.py and package.xml
@add ~/ros2_ws/src/opencv_demo_py/setup.py after 'console_scripts': [
```py
            'edge_detector = opencv_demo_py.edge_detector:main',
```
OpenCV itself and the test camera are dependencies, too. `rosdep` installs them.
@add ~/ros2_ws/src/opencv_demo_py/package.xml after <license>Apache-2.0</license>
```xml
  <exec_depend>python3-opencv</exec_depend>
  <exec_depend>image_tools</exec_depend>
```
## Install, build, source
@real 1 cd ~/ros2_ws
@real 1 rosdep install --from-paths src --ignore-src -y
@real 1 colcon build --packages-select opencv_demo_py
@see 1 package finished
@real 1 source install/setup.bash
## Camera on
@real 2 ros2 run image_tools cam2image --ros-args -p burger_mode:=true
@see Publishing image
With a webcam, leave out everything from `--ros-args` on.
@real 1 ros2 run opencv_demo_py edge_detector
@see Edges found in a picture of 320 x 240
## Look at the result
@real 3 ros2 topic info /edges
@see sensor_msgs/msg/Image
To see the picture itself, open a window and choose `/edges` in it:
```sh
ros2 run rqt_image_view rqt_image_view
```

# cameras-cpp
## What you will build
A node that takes every picture of a camera, finds the edges in it with **OpenCV**, and sends the result on. You need no camera: ROS brings a test picture along, with flying hamburgers.
> OpenCV needs a computer with ROS 2. In the simulator on this site, use the small camera further up on this page.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 opencv_demo_cpp --dependencies rclcpp sensor_msgs cv_bridge
## The node
`cv_bridge` turns a ROS message into an OpenCV picture, and back. In between, it is ordinary OpenCV.
@file ~/ros2_ws/src/opencv_demo_cpp/src/edge_detector.cpp
```cpp
#include <memory>

#include "cv_bridge/cv_bridge.hpp"
#include "opencv2/imgproc.hpp"
#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/image.hpp"

using sensor_msgs::msg::Image;

class EdgeDetector : public rclcpp::Node
{
public:
  EdgeDetector() : Node("edge_detector")
  {
    publisher_ = create_publisher<Image>("edges", 10);
    subscription_ = create_subscription<Image>(
      "image", rclcpp::SensorDataQoS(),
      [this](const Image::ConstSharedPtr msg) { on_image(msg); });
  }

private:
  void on_image(const Image::ConstSharedPtr msg)
  {
    cv::Mat picture = cv_bridge::toCvCopy(msg, "bgr8")->image;
    cv::Mat gray, edges;
    cv::cvtColor(picture, gray, cv::COLOR_BGR2GRAY);
    cv::Canny(gray, edges, 80, 160);

    // The header says when and where the picture was taken.
    publisher_->publish(*cv_bridge::CvImage(msg->header, "mono8", edges).toImageMsg());
    RCLCPP_INFO_THROTTLE(get_logger(), *get_clock(), 1000,
      "Edges found in a picture of %u x %u", msg->width, msg->height);
  }

  rclcpp::Publisher<Image>::SharedPtr publisher_;
  rclcpp::Subscription<Image>::SharedPtr subscription_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<EdgeDetector>());
  rclcpp::shutdown();
  return 0;
}
```
> In Humble, the header is `cv_bridge/cv_bridge.h`, without the letters `pp` at the end.
## CMakeLists.txt and package.xml
OpenCV is not a ROS package, so its lines look a little different.
@add ~/ros2_ws/src/opencv_demo_cpp/CMakeLists.txt after find_package(cv_bridge REQUIRED)
```cmake
find_package(OpenCV REQUIRED)

add_executable(edge_detector src/edge_detector.cpp)
target_link_libraries(edge_detector PUBLIC
  rclcpp::rclcpp sensor_msgs::sensor_msgs cv_bridge::cv_bridge ${OpenCV_LIBS})

install(TARGETS edge_detector
  DESTINATION lib/${PROJECT_NAME})
```
@add ~/ros2_ws/src/opencv_demo_cpp/package.xml after <buildtool_depend>ament_cmake</buildtool_depend>
```xml
  <depend>libopencv-dev</depend>
  <exec_depend>image_tools</exec_depend>
```
## Install, build, source
@real 1 cd ~/ros2_ws
@real 1 rosdep install --from-paths src --ignore-src -y
@real 1 colcon build --packages-select opencv_demo_cpp
@see 1 package finished
@real 1 source install/setup.bash
## Camera on
@real 2 ros2 run image_tools cam2image --ros-args -p burger_mode:=true
@see Publishing image
With a webcam, leave out everything from `--ros-args` on.
@real 1 ros2 run opencv_demo_cpp edge_detector
@see Edges found in a picture of 320 x 240
## Look at the result
@real 3 ros2 topic info /edges
@see sensor_msgs/msg/Image
To see the picture itself, open a window and choose `/edges` in it:
```sh
ros2 run rqt_image_view rqt_image_view
```
