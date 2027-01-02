# perception-py
## Where is the orange marker?
A camera sends thousands of numbers. We want just one, the middle column of the orange pixels. On a picture 320 pixels wide, column 0 is on the left and column 319 is on the right.

**Status: the shared steps and the Jazzy ending ran on the real ROS 2 Jazzy on 2 January 2027.** Start in a fresh workspace. Write the node below, then choose **one** ending for its pixel reader and build. In the simulator you can inspect the bytes yourself. On ROS 2 Jazzy, OpenCV does the counting.

The examples behind this lesson are the [ROS 2 camera node](https://github.com/ros2/demos/blob/jazzy/image_tools/src/cam2image.cpp) (Apache-2.0) and the [OpenCV 4 colour range tutorial](https://docs.opencv.org/4.x/da/d97/tutorial_threshold_inRange.html) (OpenCV 4.5 and later, Apache-2.0). Here we use red, green and blue directly so you can check the result by hand.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 spot_orange_py --dependencies rclpy
## Write the node
In Files, make `orange.py` inside `spot_orange_py/spot_orange_py`.
@file ~/ros2_ws/src/spot_orange_py/spot_orange_py/orange.py
```py
import rclpy
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Image
from spot_orange_py.pixels import middle


def main():
    rclpy.init()
    node = Node('orange_reader')

    def read(frame):
        x = middle(frame)
        result = 'No orange' if x < 0 else f'Orange at column {x:.1f}'
        node.get_logger().info(f'{frame.width} x {frame.height}: {result}')

    node.create_subscription(Image, 'image', read, qos_profile_sensor_data)
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
```
## Register the program
The subscription accepts best effort camera data. Each message is a `sensor_msgs/msg/Image`. Add its package in `package.xml`.
@add ~/ros2_ws/src/spot_orange_py/package.xml after <license>Apache-2.0</license>
```xml
  <depend>sensor_msgs</depend>
```
Add this entry in `setup.py` so `ros2 run` can find `main`.
@add ~/ros2_ws/src/spot_orange_py/setup.py after 'console_scripts': [
```py
            'orange = spot_orange_py.orange:main',
```
## In the simulator only
The simulator has no OpenCV or `cv_bridge`. Put this file beside `orange.py`. In an `rgb8` image, each pixel takes three bytes. Use `step` to find the next row because there can be padding after the last pixel.
@file ~/ros2_ws/src/spot_orange_py/spot_orange_py/pixels.py
```py
def middle(frame):
    if frame.encoding != 'rgb8' or frame.step < 3 * frame.width:
        raise ValueError('Use an rgb8 picture with three bytes per pixel')
    if len(frame.data) < frame.height * frame.step:
        raise ValueError('One or more rows are missing')
    total = 0
    count = 0
    for row in range(frame.height):
        for x in range(frame.width):
            offset = row * frame.step + 3 * x
            red, green, blue = frame.data[offset:offset + 3]
            if red >= 200 and 70 <= green <= 180 and blue <= 65:
                total += x
                count += 1
    return total / count if count else -1
```
Build from the workspace.
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select spot_orange_py
@see 1 package finished
@run 1 source install/setup.bash
Try one row of four pixels. The first two are black. The last two are orange, in columns 2 and 3. Their middle is 2.5.
@run 2 ros2 topic pub -r 1 /image sensor_msgs/msg/Image "{height: 1, width: 4, encoding: rgb8, step: 12, data: [0, 0, 0, 0, 0, 0, 255, 120, 0, 240, 100, 30]}"
@see publishing
@run 1 ros2 run spot_orange_py orange
@see 4 x 1: Orange at column 2.5
Press Ctrl+C in both terminals. Now use Kit's camera in the small model of Gazebo. Connect the same program to the camera topic with `-r`.
@run 2 ros2 launch kit_gazebo sim.launch.py
@run 1 ros2 run spot_orange_py orange --ros-args -r image:=/camera/image_raw
@see 320 x 240:
The number depends on what Kit sees. `No orange` means no pixel passed the colour test. Two orange objects can put the middle in the gap between them. Stop both terminals with Ctrl+C. You can skip the last step.
## On ROS 2 Jazzy only
Source ROS in both terminals. Put this OpenCV version beside `orange.py`. The [cv_bridge](https://github.com/ros-perception/vision_opencv/tree/jazzy/cv_bridge) library (Apache-2.0 and BSD) converts the picture to RGB. `inRange` makes a mask. Each matching pixel counts once in `m00` and contributes its column number to `m10`.
@file ~/ros2_ws/src/spot_orange_py/spot_orange_py/pixels.py
```py
import cv2
from cv_bridge import CvBridge

bridge = CvBridge()


def middle(frame):
    rgb = bridge.imgmsg_to_cv2(frame, desired_encoding='rgb8')
    mask = cv2.inRange(rgb, (200, 70, 0), (255, 180, 65))
    sums = cv2.moments(mask, binaryImage=True)
    return sums['m10'] / sums['m00'] if sums['m00'] else -1
```
Add the tools for the camera and pixel reader.
@add ~/ros2_ws/src/spot_orange_py/package.xml after <depend>sensor_msgs</depend>
```xml
  <exec_depend>image_tools</exec_depend>
  <exec_depend>cv_bridge</exec_depend>
  <exec_depend>python3-opencv</exec_depend>
```
@real 1 cd ~/ros2_ws
@real 1 rosdep install --from-paths src --ignore-src -y
@real 1 colcon build --packages-select spot_orange_py
@see 1 package finished
@real 1 source install/setup.bash
Try a picture with a known answer first. One row, four pixels, orange in columns 2 and 3. The middle is 2.5.
@real 2 ros2 topic pub -r 1 /image sensor_msgs/msg/Image "{height: 1, width: 4, encoding: rgb8, step: 12, data: [0, 0, 0, 0, 0, 0, 255, 120, 0, 240, 100, 30]}"
@see publishing
@real 1 ros2 run spot_orange_py orange
@see 4 x 1: Orange at column 2.5
Press Ctrl+C in both terminals. Now start the ROS test camera. Burger mode generates pictures without a webcam.
@real 2 ros2 run image_tools cam2image --ros-args -p burger_mode:=true
@see Publishing image
@real 1 ros2 run spot_orange_py orange
@see 320 x 240:
Each frame gives a column number or `No orange`. In our test the burger gave `No orange`, because its colours are outside the range. With a webcam, restart the camera without `--ros-args` and everything after it. Move an orange marker to the right and watch for larger numbers. Lighting changes the colours, so adjust the range and rebuild if the marker disappears. Stop both programs with Ctrl+C.

# perception-cpp
## Where is the orange marker?
A camera sends thousands of numbers. We want just one, the middle column of the orange pixels. On a picture 320 pixels wide, column 0 is on the left and column 319 is on the right.

**Status: the shared steps and the Jazzy ending ran on the real ROS 2 Jazzy on 2 January 2027.** Start in a fresh workspace. Write the node below, then choose **one** ending for its pixel reader and build. In the simulator you can inspect the bytes yourself. On ROS 2 Jazzy, OpenCV does the counting.

The examples behind this lesson are the [ROS 2 camera node](https://github.com/ros2/demos/blob/jazzy/image_tools/src/cam2image.cpp) (Apache-2.0) and the [OpenCV 4 colour range tutorial](https://docs.opencv.org/4.x/da/d97/tutorial_threshold_inRange.html) (OpenCV 4.5 and later, Apache-2.0). Here we use red, green and blue directly so you can check the result by hand.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 spot_orange_cpp --dependencies rclcpp
## Write the node
In Files, make `orange.cpp` inside `spot_orange_cpp/src`.
@file ~/ros2_ws/src/spot_orange_cpp/src/orange.cpp
```cpp
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/image.hpp"
#include "pixels.hpp"

int main(int argc, char ** argv)
{
  using Image = sensor_msgs::msg::Image;
  rclcpp::init(argc, argv);
  auto node = std::make_shared<rclcpp::Node>("orange_reader");
  auto log = node->get_logger();
  auto input = node->create_subscription<Image>(
    "image", rclcpp::SensorDataQoS(), [log](Image::ConstSharedPtr frame) {
      double x = middle(frame);
      if (x < 0) {
        RCLCPP_INFO(log, "%u x %u: No orange", frame->width, frame->height);
      } else {
        RCLCPP_INFO(log, "%u x %u: Orange at column %.1f", frame->width, frame->height, x);
      }
    });
  rclcpp::spin(node);
  rclcpp::shutdown();
  return 0;
}
```
## Register the program
The subscription accepts best effort camera data. Each message is a `sensor_msgs/msg/Image`. Add its package in `package.xml`.
@add ~/ros2_ws/src/spot_orange_cpp/package.xml after <license>Apache-2.0</license>
```xml
  <depend>sensor_msgs</depend>
```
In `CMakeLists.txt`, tell the compiler what to link and where to install the program.
@add ~/ros2_ws/src/spot_orange_cpp/CMakeLists.txt after find_package(rclcpp REQUIRED)
```cmake
find_package(sensor_msgs REQUIRED)
add_executable(orange src/orange.cpp)
target_link_libraries(orange PUBLIC rclcpp::rclcpp ${sensor_msgs_TARGETS})
install(TARGETS orange DESTINATION lib/${PROJECT_NAME})
```
## In the simulator only
The simulator has no OpenCV or `cv_bridge`. Put this file beside `orange.cpp`. In an `rgb8` image, each pixel takes three bytes. Use `step` to find the next row because there can be padding after the last pixel.
@file ~/ros2_ws/src/spot_orange_cpp/src/pixels.hpp
```cpp
#pragma once
#include <cstddef>
#include <stdexcept>
#include "sensor_msgs/msg/image.hpp"

inline double middle(sensor_msgs::msg::Image::ConstSharedPtr frame)
{
  if (frame->encoding != "rgb8" || frame->step < 3ULL * frame->width ||
      frame->height * 1ULL * frame->step > frame->data.size()) {
    throw std::invalid_argument("Use a complete rgb8 picture");
  }
  double total = 0;
  unsigned count = 0;
  for (unsigned row = 0; row < frame->height; ++row) {
    for (unsigned x = 0; x < frame->width; ++x) {
      std::size_t i = std::size_t(row) * frame->step + 3 * x;
      const auto & bytes = frame->data;
      if (bytes[i] >= 200 && bytes[i+1] >= 70 && bytes[i+1] <= 180 && bytes[i+2] <= 65) {
        total += x;
        ++count;
      }
    }
  }
  return count ? total / count : -1.0;
}
```
Build from the workspace.
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select spot_orange_cpp
@see 1 package finished
@run 1 source install/setup.bash
Try one row of four pixels. The first two are black. The last two are orange, in columns 2 and 3. Their middle is 2.5.
@run 2 ros2 topic pub -r 1 /image sensor_msgs/msg/Image "{height: 1, width: 4, encoding: rgb8, step: 12, data: [0, 0, 0, 0, 0, 0, 255, 120, 0, 240, 100, 30]}"
@see publishing
@run 1 ros2 run spot_orange_cpp orange
@see 4 x 1: Orange at column 2.5
Press Ctrl+C in both terminals. Now use Kit's camera in the small model of Gazebo. Connect the same program to the camera topic with `-r`.
@run 2 ros2 launch kit_gazebo sim.launch.py
@run 1 ros2 run spot_orange_cpp orange --ros-args -r image:=/camera/image_raw
@see 320 x 240:
The number depends on what Kit sees. `No orange` means no pixel passed the colour test. Two orange objects can put the middle in the gap between them. Stop both terminals with Ctrl+C. You can skip the last step.
## On ROS 2 Jazzy only
Source ROS in both terminals. Put this OpenCV version beside `orange.cpp`. The [cv_bridge](https://github.com/ros-perception/vision_opencv/tree/jazzy/cv_bridge) library (Apache-2.0 and BSD) converts the picture to RGB. `inRange` makes a mask. Each matching pixel counts once in `m00` and contributes its column number to `m10`.
@file ~/ros2_ws/src/spot_orange_cpp/src/pixels.hpp
```cpp
#pragma once
#include "cv_bridge/cv_bridge.hpp"
#include "opencv2/imgproc.hpp"

inline double middle(sensor_msgs::msg::Image::ConstSharedPtr frame)
{
  auto rgb = cv_bridge::toCvCopy(frame, "rgb8");
  cv::Mat mask;
  cv::inRange(rgb->image, cv::Scalar(200, 70, 0), cv::Scalar(255, 180, 65), mask);
  auto sums = cv::moments(mask, true);
  return sums.m00 ? sums.m10 / sums.m00 : -1.0;
}
```
Add the tools for the camera and pixel reader.
@add ~/ros2_ws/src/spot_orange_cpp/package.xml after <depend>sensor_msgs</depend>
```xml
  <exec_depend>image_tools</exec_depend>
  <depend>cv_bridge</depend>
  <depend>libopencv-dev</depend>
```
@add ~/ros2_ws/src/spot_orange_cpp/CMakeLists.txt after target_link_libraries(orange PUBLIC rclcpp::rclcpp ${sensor_msgs_TARGETS})
```cmake
find_package(cv_bridge REQUIRED)
find_package(OpenCV REQUIRED COMPONENTS core imgproc)
target_link_libraries(orange PUBLIC cv_bridge::cv_bridge ${OpenCV_LIBS})
```
@real 1 cd ~/ros2_ws
@real 1 rosdep install --from-paths src --ignore-src -y
@real 1 colcon build --packages-select spot_orange_cpp
@see 1 package finished
@real 1 source install/setup.bash
Try a picture with a known answer first. One row, four pixels, orange in columns 2 and 3. The middle is 2.5.
@real 2 ros2 topic pub -r 1 /image sensor_msgs/msg/Image "{height: 1, width: 4, encoding: rgb8, step: 12, data: [0, 0, 0, 0, 0, 0, 255, 120, 0, 240, 100, 30]}"
@see publishing
@real 1 ros2 run spot_orange_cpp orange
@see 4 x 1: Orange at column 2.5
Press Ctrl+C in both terminals. Now start the ROS test camera. Burger mode generates pictures without a webcam.
@real 2 ros2 run image_tools cam2image --ros-args -p burger_mode:=true
@see Publishing image
@real 1 ros2 run spot_orange_cpp orange
@see 320 x 240:
Each frame gives a column number or `No orange`. In our test the burger gave `No orange`, because its colours are outside the range. With a webcam, restart the camera without `--ros-args` and everything after it. Move an orange marker to the right and watch for larger numbers. Lighting changes the colours, so adjust the range and rebuild if the marker disappears. Stop both programs with Ctrl+C.
