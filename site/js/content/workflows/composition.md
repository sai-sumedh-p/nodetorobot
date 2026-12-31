# composition-cpp
## Workspace and package
Components are written in C++. The library is `rclcpp_components`.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 my_components --dependencies rclcpp rclcpp_components std_msgs
## The node
Three things are different from a normal node: it lives in a namespace, the constructor takes `NodeOptions`, and a macro at the end takes the place of `main`.
@file ~/ros2_ws/src/my_components/src/talker_component.cpp
```cpp
#include <chrono>
#include <memory>
#include <string>
#include <utility>

#include "rclcpp/rclcpp.hpp"
#include "rclcpp_components/register_node_macro.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;

namespace my_components
{
class Talker : public rclcpp::Node
{
public:
  explicit Talker(const rclcpp::NodeOptions & options) : Node("talker", options)
  {
    publisher_ = create_publisher<std_msgs::msg::String>("chatter", 10);
    timer_ = create_wall_timer(1s, [this]() {
      auto msg = std::make_unique<std_msgs::msg::String>();
      msg->data = "Hello World: " + std::to_string(++count_);
      RCLCPP_INFO(get_logger(), "Publishing: '%s'", msg->data.c_str());
      publisher_->publish(std::move(msg));  // given away, so nobody has to copy it
    });
  }

private:
  size_t count_ = 0;
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr publisher_;
  rclcpp::TimerBase::SharedPtr timer_;
};
}  // namespace my_components

RCLCPP_COMPONENTS_REGISTER_NODE(my_components::Talker)
```
## CMakeLists.txt: a library, not a program
`rclcpp_components_register_node` announces the component. With `EXECUTABLE`, it also makes an ordinary program of it, so you can use both ways.
@add ~/ros2_ws/src/my_components/CMakeLists.txt after find_package(std_msgs REQUIRED)
```cmake

add_library(talker_component SHARED src/talker_component.cpp)
target_link_libraries(talker_component PUBLIC
  rclcpp::rclcpp rclcpp_components::component std_msgs::std_msgs)

rclcpp_components_register_node(talker_component
  PLUGIN "my_components::Talker"
  EXECUTABLE talker)

install(TARGETS talker_component
  ARCHIVE DESTINATION lib
  LIBRARY DESTINATION lib
  RUNTIME DESTINATION bin)
```
## Install, build, source
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select my_components
@see 1 package finished
@run 1 source install/setup.bash
## As a program of its own
@run 1 ros2 run my_components talker
@see Publishing: 'Hello World: 1'
## In a container, together with others
Many nodes, one process. The simulator on this site can load only the components that come with ROS 2, so do this step on a computer with ROS 2.
@real 1 ros2 run rclcpp_components component_container
@real 2 source ~/ros2_ws/install/setup.bash
@real 2 ros2 component types
@see my_components::Talker
@real 2 ros2 component load /ComponentManager my_components my_components::Talker
@see Loaded component 1
@real 2 ros2 component list
@see /talker
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
