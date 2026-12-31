# nodes-py
## Make a workspace
A workspace is a folder with a folder `src` in it. You need it only once, for all your packages.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
## Make a package
A package is a folder with a label. This command writes all its files for you, and a first small program.
@run 1 ros2 pkg create --build-type ament_python --license Apache-2.0 --node-name my_node my_package --dependencies rclpy
## Write the node
Replace what is in the file. The folder `my_package` is there twice: your code belongs in the inner one.
@file ~/ros2_ws/src/my_package/my_package/my_node.py
```py
import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node


class MyNode(Node):
    def __init__(self):
        super().__init__('my_node')
        self.count = 0
        self.create_timer(1.0, self.on_timer)

    def on_timer(self):
        self.count += 1
        self.get_logger().info(f'Hello, I am alive: {self.count}')


def main():
    rclpy.init()
    node = MyNode()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass  # somebody pressed Ctrl+C
    finally:
        node.destroy_node()
        rclpy.try_shutdown()


if __name__ == '__main__':
    main()
```
## Tell ROS that the program exists
`--node-name` has already done it. Open `setup.py` and look for this line. Left of `=` is the name for `ros2 run`, right of it the package, the file and the function.
```py ~/ros2_ws/src/my_package/setup.py
    entry_points={
        'console_scripts': [
            'my_node = my_package.my_node:main'
        ],
    },
```
For a second program, add a second line. Do not forget the comma between them.
## Install, build, source
Always from the workspace, never from inside `src`. `rosdep` installs what `package.xml` asks for.
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select my_package
@see 1 package finished
@run 1 source install/setup.bash
## Run it
@run 1 ros2 run my_package my_node
@see Hello, I am alive: 1
In a second terminal, look at it from outside:
@run 2 ros2 node list
@see /my_node
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
Stop it with Ctrl+C. After every change in the code: build, source, run.

# nodes-cpp
## Make a workspace
A workspace is a folder with a folder `src` in it. You need it only once, for all your packages.
@run 1 mkdir -p ~/ros2_ws/src
@run 1 cd ~/ros2_ws/src
## Make a package
@run 1 ros2 pkg create --build-type ament_cmake --license Apache-2.0 --node-name my_node my_package --dependencies rclcpp
## Write the node
Replace what is in the file.
@file ~/ros2_ws/src/my_package/src/my_node.cpp
```cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class MyNode : public rclcpp::Node
{
public:
  MyNode() : Node("my_node")
  {
    timer_ = create_wall_timer(1s, [this]() {
      RCLCPP_INFO(get_logger(), "Hello, I am alive: %d", ++count_);
    });
  }

private:
  int count_ = 0;
  rclcpp::TimerBase::SharedPtr timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<MyNode>());
  rclcpp::shutdown();
  return 0;
}
```
## Read the build file
`--node-name` has already written these lines into `CMakeLists.txt`. Every C++ program in ROS needs all four parts: **find** what you use, **make** the program, **link** it, **install** it.
```cmake ~/ros2_ws/src/my_package/CMakeLists.txt
find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)

add_executable(my_node src/my_node.cpp)
target_link_libraries(my_node PUBLIC rclcpp::rclcpp)

install(TARGETS my_node
  DESTINATION lib/${PROJECT_NAME})

ament_package()
```
Without `install`, the program is built, but `ros2 run` says `No executable found`.
## Install, build, source
Always from the workspace, never from inside `src`.
@run 1 cd ~/ros2_ws
@run 1 rosdep install --from-paths src --ignore-src -y
@run 1 colcon build --packages-select my_package
@see 1 package finished
@run 1 source install/setup.bash
## Run it
@run 1 ros2 run my_package my_node
@see Hello, I am alive: 1
In a second terminal, look at it from outside:
@run 2 ros2 node list
@see /my_node
Is the list empty? Ask again. The first `ros2` command starts a small helper that needs a moment.
Stop it with Ctrl+C. After every change in the code: build, then run again.
