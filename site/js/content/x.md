# x1

Python reads your file and does what it says, line by line. C++ first translates the whole file into a program for the processor. That takes a moment. Afterwards it runs ten to a hundred times faster. Most of ROS 2 itself is written in C++.

## Compile, then run

`g++` is the compiler. `-o` gives the finished program a name:

```sh
g++ hello.cpp -o hello
```

The result is a new file called `hello`. You start it with `./hello`, which means: the program `hello` in this folder.

@do Compile hello.cpp and start the program.
@run 1 g++ hello.cpp -o hello
@run 1 ./hello
@deep
The first time, this page loads a real C++ compiler, about 40 MB. Your browser keeps it for the next visit. In this lab, Clang does the work of g++. On your own computer, `sudo apt install build-essential` installs g++.
@end

## Read your first C++ program

Look at `hello.cpp` in the **Code** view. Most of it has a twin in Python:

| Python | C++ |
|---|---|
| `import math` | `#include <cmath>` |
| `name = 'Kit'` | `std::string name = "Kit";` |
| `print('Hi', name)` | `std::cout << "Hi " << name << std::endl;` |
| four spaces make a block | `{` and `}` make a block |
| the end of the line ends a statement | `;` ends a statement |
| `# a comment` | `// a comment` |

Every program starts in `main`. `std::` means "from the standard library".

@ask You change the text in hello.cpp and save it. What does ./hello print now?
- The new text
+ The old text, until you compile again
- Nothing, the program is broken
- An error, because the file has changed
@why `hello` is a finished program. It no longer needs hello.cpp and does not look at it. Forgetting to compile is the most common reason for "my change does nothing" in C++.

## Every value has a type

In Python, a name can hold anything. In C++, you say what it holds, once, when you create it:

```cpp
int turns = 12;            // a whole number
double radius = 0.036;     // a number with a point
bool ready = true;         // true or false
std::string name = "Kit";  // text, always in double quotes
```

Functions say it too. First what comes out, then what goes in:

```cpp
double half(double x)
{
  return x / 2;
}
```

@do Complete wheel.cpp: distance() returns 2 * M_PI * radius * turns. Compile it and run it.
@hint The function needs one line: return 2 * M_PI * radius * turns; Do not forget the semicolon.
@hint Then: g++ wheel.cpp -o wheel and ./wheel
@file ~/cpp/wheel.cpp
```cpp
#include <cmath>
#include <iostream>

// How far a wheel rolls: radius in metres, turns as a whole number.
double distance(double radius, int turns)
{
  return 2 * M_PI * radius * turns;
}

int main()
{
  std::cout << distance(0.036, 12) << " m" << std::endl;
  return 0;
}
```
@key 1 g++ wheel.cpp -o wheel
@key 1 ./wheel
@deep
`auto d = distance(0.036, 12);` lets the compiler work out the type. It is still a `double`, and it stays one. ROS code uses `auto` a lot, because its type names are long.
@end

## Let the compiler find it

The compiler checks the whole file before anything runs. Try it on a file with two mistakes:

```sh
g++ broken.cpp -o broken
```

Each message starts with the place. `broken.cpp:5:7` means line 5, character 7. Repair the **first** error first. The ones below it are often only its echo.

@do Repair both mistakes in broken.cpp, so that it prints: battery 87 percent
@run 1 g++ broken.cpp -o broken
@solve sub ~/cpp/broken.cpp "87" => 87
@solve sub ~/cpp/broken.cpp std::endl\n => std::endl;\n
@key 1 g++ broken.cpp -o broken
@key 1 ./broken
@hint In line 5, "87" in quotes is text. An int needs a number: 87.
@hint In line 6, something is missing at the very end of the line.
@deep
On your computer, g++ words these a little differently: "invalid conversion from 'const char*' to 'int'". The place and the meaning are the same.
@end

## Whole numbers cut off

An encoder counts 1440 ticks per turn. This is how one would write it in a hurry:

```cpp
int ticks = 5000;
double turns = ticks / 1440;
```

@ask What is in turns?
- 3.47
+ 3.0
- 5000
- Nothing, the compiler refuses
@why Both sides of the `/` are whole numbers, so C++ throws the remainder away and gets 3. Only then does it become a double. `ticks / 1440.0` gives 3.47. In Python, `/` always keeps the decimals, so this one catches everybody who comes from there.

## Lists and loops

`std::vector` is the list of C++. All its entries have the same type, which is written in `< >`:

```cpp
std::vector<double> ranges = {1.2, 0.4, 3.0};
ranges.push_back(2.2);       // add one at the end
int n = ranges.size();       // 4

for (double r : ranges) {    // for r in ranges:
  if (r < 0.5) {             // if r < 0.5:
    std::cout << "close" << std::endl;
  }
}
```

@do Complete nearest.cpp: find the smallest distance, but ignore everything up to 0.1. Compile it and run it.
@hint Inside the loop: if r is greater than 0.1 and smaller than nearest, then nearest = r.
@hint "and" is written && in C++: if (r > 0.1 && r < nearest)
@file ~/cpp/nearest.cpp
```cpp
#include <iostream>
#include <vector>

int main()
{
  // Distances of a lidar in metres. 0.0 means that nothing came back.
  std::vector<double> ranges = {1.25, 0.0, 0.84, 0.31, 2.4, 0.05, 0.97};
  double nearest = 100.0;

  // Go through ranges and keep the smallest good one in nearest.
  for (double r : ranges) {
    if (r > 0.1 && r < nearest) {
      nearest = r;
    }
  }

  std::cout << "nearest: " << nearest << std::endl;
  return 0;
}
```
@key 1 g++ nearest.cpp -o nearest
@key 1 ./nearest

@recap
- `g++ file.cpp -o name` compiles, `./name` runs. After every change: compile again
- Every name has a type: `int`, `double`, `bool`, `std::string`, `std::vector<double>`
- Statements end with `;`, blocks are in `{ }`
- Read the first error first: file, line, column, reason
- `5000 / 1440` is 3, `5000 / 1440.0` is 3.47
@end

# x2

The same beacon as in {{c2}}, written in C++. The ideas are the ones you know: a class, a publisher, a timer. What is new are the types, and a file that says how to build it.

## Create a C++ package

`--build-type ament_cmake` makes a C++ package. **CMake** will build it, the tool that nearly every C++ project uses.

@do Go to ~/ros2_ws/src and create the package kit_cpp.
@run 1 cd ~/ros2_ws/src
@run 1 ros2 pkg create kit_cpp --build-type ament_cmake --license Apache-2.0 --dependencies rclcpp std_msgs

## Look around in it

| Python package | C++ package |
|---|---|
| `package.xml` | `package.xml` |
| `setup.py` | `CMakeLists.txt` |
| `kit_py/beacon.py` | `src/beacon.cpp` |
| | `include/kit_cpp/` for shared headers |

@ask Where do you say that there is a program called beacon?
- In package.xml
+ In CMakeLists.txt
- In src/beacon.cpp
- Nowhere, colcon finds it
@why package.xml says which other packages you need. CMakeLists.txt says which programs to build, from which files, and where to install them.

## Write the node

We have put the beginning of a node into `src/beacon.cpp`. Compare the two languages:

```py Python
self.pub = self.create_publisher(String, 'beacon', 10)
self.create_timer(0.5, self.send)
```

```cpp C++
pub_ = create_publisher<std_msgs::msg::String>("beacon", 10);
timer_ = create_wall_timer(500ms, [this]() { send(); });
```

The message type goes in `< >`. `[this]() { send(); }` is a small function without a name, a **lambda**. It says: when the time comes, call my `send()`.

@do Fill the two gaps in beacon.cpp: create the publisher and the timer, and publish the message in send().
@hint In the constructor go the two C++ lines from above.
@hint In send(): msg.data = "Kit is here " + std::to_string(++count_); and then pub_->publish(msg);
@file ~/ros2_ws/src/kit_cpp/src/beacon.cpp
```cpp
#include <chrono>
#include <memory>
#include <string>

#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/string.hpp"

using namespace std::chrono_literals;

class Beacon : public rclcpp::Node
{
public:
  Beacon() : Node("beacon")
  {
    pub_ = create_publisher<std_msgs::msg::String>("beacon", 10);
    timer_ = create_wall_timer(500ms, [this]() { send(); });
  }

private:
  void send()
  {
    std_msgs::msg::String msg;
    msg.data = "Kit is here " + std::to_string(++count_);
    pub_->publish(msg);
  }

  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
  int count_ = 0;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Beacon>());
  rclcpp::shutdown();
  return 0;
}
```
@deep
The underscore in `pub_` has no meaning for C++. It is a habit in ROS code: it shows that the name belongs to the object, like `self.pub` in Python. The object must keep the publisher and the timer. If they were only created and not stored, they would be destroyed at the end of the constructor, and nothing would ever happen.
@end

## Tell CMake about it

Three commands are missing in `CMakeLists.txt`. They belong below the `find_package` lines and above `ament_package()`:

```cmake
add_executable(beacon src/beacon.cpp)
target_link_libraries(beacon PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

install(TARGETS beacon DESTINATION lib/${PROJECT_NAME})
```

1. Build a program called beacon from this file.
2. It uses these two packages.
3. Copy it to the place where `ros2 run` looks.

@do Add the three commands to CMakeLists.txt.
@file ~/ros2_ws/src/kit_cpp/CMakeLists.txt
```txt
cmake_minimum_required(VERSION 3.20)
project(kit_cpp)

if(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

# find dependencies
find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)
find_package(std_msgs REQUIRED)

add_executable(beacon src/beacon.cpp)
target_link_libraries(beacon PUBLIC rclcpp::rclcpp std_msgs::std_msgs)

install(TARGETS beacon DESTINATION lib/${PROJECT_NAME})

ament_package()
```
@hint Copy the block from above. The order of the three commands matters: first the program, then what it needs.
@deep
In code for Jazzy and older releases you will see `ament_target_dependencies(beacon rclcpp std_msgs)`. It does the same as `target_link_libraries`. Lyrical no longer has it and says `Unknown CMake command`. The line above works everywhere.
@end

## Build and run

@do Build the package, source the workspace, and start the beacon.
@run 1 cd ~/ros2_ws
@run 1 colcon build --packages-select kit_cpp
@run 1 source install/setup.bash
@run 1 ros2 run kit_cpp beacon

## Listen to it

A listener cannot tell which language the sender is written in. On the wire, both look the same.

@do Watch /beacon in terminal 2.
@run 2 ros2 topic echo /beacon

## Send faster

@do Let the beacon send five times per second. Stop it, change it, build, run.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_cpp/src/beacon.cpp 500ms => 200ms
@key 1 colcon build --packages-select kit_cpp
@key 1 ros2 run kit_cpp beacon
@hint Five times per second is every 200ms.
@hint Three steps, always in this order: stop with Ctrl+C, colcon build, ros2 run.

## One option that does not help

In Python, `colcon build --symlink-install` spared you the next build.

@ask Does it do the same for beacon.cpp?
- Yes, links work for every file
+ No, a C++ file has to be compiled again after each change
- Only when the node is not running
- Only with CMake 4
@why A link to beacon.cpp would not help: what runs is the compiled program. The option still helps with launch files and settings in a C++ package.

@recap
- `ros2 pkg create name --build-type ament_cmake --dependencies ...`
- `create_publisher<Type>("topic", 10)` and `create_wall_timer(500ms, [this]() { ... })`
- CMakeLists.txt: `add_executable`, `target_link_libraries`, `install(TARGETS ...)`
- Change, `colcon build`, restart. There is no shortcut in C++
@end

# x3

A camera sends 2.7 megabytes with every picture. Copy each one a few times on its way, and the computer is busy with nothing else. In C++ you decide what gets copied. That is its superpower, and the source of most of its bugs.

## Receive a picture

```cpp
sub_ = create_subscription<sensor_msgs::msg::Image>(
  "image", 10, [this](sensor_msgs::msg::Image::ConstSharedPtr msg) { on_image(msg); });
```

`msg` is a **pointer**: not the picture itself, but the place where it is. With a pointer you write an arrow instead of a dot: `msg->width`.

`watcher.cpp` is nearly ready. A camera is running in the background.

@do Create the subscription in watcher.cpp, then build and run: ros2 run kit_cam watcher
@hint Put the statement from above into the constructor, where the comment is.
@file ~/ros2_ws/src/kit_cam/src/watcher.cpp
```cpp
#include <chrono>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/image.hpp"

// How bright is the picture? Looks at every 1000th byte.
double brightness(sensor_msgs::msg::Image image)
{
  double sum = 0;
  size_t n = 0;
  for (size_t i = 0; i < image.data.size(); i += 1000) {
    sum += image.data[i];
    n++;
  }
  return n > 0 ? sum / n : 0;
}

class Watcher : public rclcpp::Node
{
public:
  Watcher() : Node("watcher")
  {
    sub_ = create_subscription<sensor_msgs::msg::Image>(
      "image", 10, [this](sensor_msgs::msg::Image::ConstSharedPtr msg) { on_image(msg); });
  }

private:
  void on_image(sensor_msgs::msg::Image::ConstSharedPtr msg)
  {
    auto start = std::chrono::steady_clock::now();
    double b = brightness(*msg);
    std::chrono::duration<double, std::milli> took = std::chrono::steady_clock::now() - start;
    RCLCPP_INFO(get_logger(), "%u x %u, brightness %.0f, took %.3f ms", msg->width, msg->height, b, took.count());
  }

  rclcpp::Subscription<sensor_msgs::msg::Image>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Watcher>());
  rclcpp::shutdown();
  return 0;
}
```
@key 1 colcon build --packages-select kit_cam
@key 1 source install/setup.bash
@key 1 ros2 run kit_cam watcher

## Four signs to know

| You see | It means |
|---|---|
| `Image image` | a picture of its own. Passing it along **copies** it |
| `const Image & image` | the original under a second name. Nothing is copied, and you promise not to change it |
| `ConstSharedPtr msg` | a pointer. Several can share one picture. It is deleted when the last one is gone |
| `*msg` | from the pointer to the picture itself |

@ask ROS calls on_image(ConstSharedPtr msg). How much is copied for this call?
- The whole picture, 2.7 MB
+ Only the pointer, a few bytes
- One row of pixels
- Nothing at all, not even the pointer
@why The picture stays where it is. What is handed over is the note that says where to find it.

## Find the hidden copy

`took 0.35 ms` or more, only to look at a few thousand bytes? Look at the first line of `brightness`:

```cpp
double brightness(sensor_msgs::msg::Image image)
```

It wants a picture of its own. So C++ makes a complete copy for each call, and throws it away at the end. Nothing warns you.

@do Change brightness so that it takes the original, without a copy. Build and run again.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_cam/src/watcher.cpp brightness(sensor_msgs::msg::Image image) => brightness(const sensor_msgs::msg::Image & image)
@key 1 colcon build --packages-select kit_cam
@key 1 ros2 run kit_cam watcher
@hint The second row of the table: const, the type, &, the name.
@hint double brightness(const sensor_msgs::msg::Image & image)

## Two nodes in one program

Between two programs, a message always has to be copied: it is packed, sent and unpacked. Two nodes in the **same** program can simply pass the picture on. `pipeline.cpp` has a camera and a viewer in one program, and both print where the picture is in memory.

@do Stop the watcher and start the pipeline. Compare the two addresses.
@solve stop 1
@run 1 ros2 run kit_cam pipeline

## Pass it on instead of copying

The addresses differ, so the picture was copied. Two changes make the difference:

1. Both nodes get the option `use_intra_process_comms(true)`. It is already in `main()`, but set to `false`.
2. The camera gives the picture away. `publish(*image)` hands over a copy. `publish(std::move(image))` hands over the picture itself.

`image` is a `std::unique_ptr`: a pointer with exactly one owner. `std::move` changes the owner.

@do Make both changes in pipeline.cpp, build, and run it. The two addresses must be the same.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_cam/src/pipeline.cpp use_intra_process_comms(false) => use_intra_process_comms(true)
@solve sub ~/ros2_ws/src/kit_cam/src/pipeline.cpp publish(*image) => publish(std::move(image))
@key 1 colcon build --packages-select kit_cam
@key 1 ros2 run kit_cam pipeline
@hint In main(): use_intra_process_comms(true). In send(): pub_->publish(std::move(image));
@deep
This is why big robots put the camera driver and the image processing into one program. In {{e6}} you saw how: components are nodes that can be loaded into one process. For this, they are written like the class here.
@end

## After the move

```cpp
pub_->publish(std::move(image));
RCLCPP_INFO(get_logger(), "sent %u x %u", image->width, image->height);
```

@ask What happens in the second line?
- It prints the size as usual
+ The program crashes: image no longer points to anything
- The compiler refuses to build it
- It prints 0 x 0
@why After the move, `image` is empty. Following an empty pointer ends the program with "Segmentation fault". Read what you need before you give something away.

@recap
- A type without a sign means: my own copy
- `const Type & name` for anything bigger than a number
- `msg->field` with a pointer, `msg.field` without
- Same program, intra-process on, `std::move`: no copy at all
- After `std::move`, hands off
@end

# x4

This node is complete enough for a real robot. It sits between the driver and the turtle, and makes sure nobody drives too fast. It has a setting, a service, a class in its own files, and a test.

## A setting with a type

`limiter.cpp` hears `/cmd_vel_in`, limits the speed, and passes it on to `/turtle1/cmd_vel`. The limit is still fixed. Make it a parameter:

```cpp
max_speed_ = declare_parameter("max_speed", 1.0);
```

The type comes from the default value. `1.0` makes it a `double`, `1` would make it an `int`.

@do Declare max_speed in the constructor. Build, and start the limiter with a limit of 0.5.
@hint The comment in the constructor shows the place.
@solve sub ~/ros2_ws/src/kit_drive/src/limiter.cpp // 1. Declare the parameter max_speed here. => max_speed_ = declare_parameter("max_speed", 1.0);
@key 1 colcon build --packages-select kit_drive
@key 1 source install/setup.bash
@run 1 ros2 run kit_drive limiter --ros-args -p max_speed:=0.5

## Try it

@do Ask for a speed of 5.0 on /cmd_vel_in and watch the turtle crawl.
@run 2 ros2 topic pub --once /cmd_vel_in geometry_msgs/msg/Twist "{linear: {x: 5.0}}"

## Changes while it runs

`declare_parameter` reads the value once. When somebody uses `ros2 param set` later, ROS asks your node: is this value all right? You answer in a callback, and store the new value there:

```cpp
rcl_interfaces::msg::SetParametersResult result;
result.successful = true;
for (const auto & p : params) {
  if (p.get_name() == "max_speed") {
    if (p.as_double() < 0) {
      result.successful = false;
      result.reason = "max_speed must not be negative";
    } else {
      max_speed_ = p.as_double();
    }
  }
}
return result;
```

@do Put this into on_params(). Build and run. Then set max_speed to 2.0, and try -1.0 as well: it must be refused.
@solve stop 1
@solve do params
@key 1 colcon build --packages-select kit_drive
@key 1 ros2 run kit_drive limiter
@key 2 ros2 param set /limiter max_speed 2.0
@key 2 ros2 param set /limiter max_speed -1.0
@hint Replace the whole body of on_params() with the block above.
@hint Stop, build and start the limiter in terminal 1. Use terminal 2 for ros2 param set.
@deep
The callback only runs because somebody holds on to it: `on_set_ = add_on_set_parameters_callback(...)`. Without storing the result, the callback is removed again at once. That is a classic mistake: everything compiles, and nothing happens.
@end

## An emergency stop

A service in C++ gets two pointers: the request to read, and the response to fill in.

```cpp
void on_enable(
  const std::shared_ptr<std_srvs::srv::SetBool::Request> request,
  std::shared_ptr<std_srvs::srv::SetBool::Response> response)
```

`SetBool` has `request->data`, `response->success` and `response->message`. The service is already created, and `on_cmd` already sends zeros while `enabled_` is false. Only the function is empty.

@do Write on_enable(): store request->data in enabled_, and set response->success to true. Build, run, and switch the limiter off: ros2 service call /limiter/enable std_srvs/srv/SetBool "{data: false}"
@solve stop 1
@solve sub ~/ros2_ws/src/kit_drive/src/limiter.cpp // 3. Store request->data in enabled_, and set response->success. => enabled_ = request->data;\n  response->success = true;
@key 1 colcon build --packages-select kit_drive
@key 1 ros2 run kit_drive limiter
@key 2 ros2 service call /limiter/enable std_srvs/srv/SetBool "{data: false}"
@hint Two lines: enabled_ = request->data; and response->success = true;
@hint Call the service in terminal 2 while the limiter runs in terminal 1.

## Header and source

Our class is spread over two files. `include/kit_drive/limiter.hpp` says **what** there is: the class, its functions, its members. `src/limiter.cpp` says **how** the functions work. Other files only need the header:

```cpp
#include "kit_drive/limiter.hpp"
```

@ask You add a new function to limiter.cpp, but not to the class in limiter.hpp. What do you get?
- Nothing special, it works
+ An error from the compiler: the class has no function with that name
- A warning when the node starts
- The function exists, but it is private
@why The header is the contract. The compiler compares both files, and complains with "out-of-line definition does not match any declaration", or on your computer with "no declaration matches".

## A test finds what you missed

`limit()` in `limit.hpp` does the arithmetic. It has a test, written with GoogleTest:

```cpp
TEST(Limit, KeepsSlowSpeeds) { EXPECT_DOUBLE_EQ(limit(0.3, 1.0), 0.3); }
```

@do Run the tests of kit_drive: colcon test, then colcon test-result --verbose. One fails. Repair limit().
@run 2 colcon test --packages-select kit_drive
@run 2 colcon test-result --verbose
@solve sub ~/ros2_ws/src/kit_drive/include/kit_drive/limit.hpp return std::min(value, max); => return std::clamp(value, -max, max);
@key 2 colcon build --packages-select kit_drive
@key 2 colcon test --packages-select kit_drive
@hint The message shows which speed went wrong. What does std::min do with -5?
@hint std::clamp(value, low, high) limits in both directions. Here low is -max.
@hint Build before you test again. The test is a compiled program, too.

@recap
- `declare_parameter("name", 1.0)`: the default value decides the type
- Keep what you create: publishers, timers, services, callback handles
- A service callback gets a request and a response, both as pointers
- `.hpp` says what there is, `.cpp` how it works
- `ament_add_gtest` in CMake, `colcon test`, `colcon test-result --verbose`
@end

# x5

A node with one thread does one thing at a time. With several threads it does more, and it can go wrong in ways that no test finds for months. In this level you will cause such a mistake, catch it, and lock it out.

## One slow callback

`odometer.cpp` counts the ticks of two wheels. Each wheel reports every 2 ms. Once per second, the node also updates a display, and that takes 300 ms.

@do Build kit_odom, start the odometer and read its reports for a few seconds.
@run 1 colcon build --packages-select kit_odom
@run 1 source install/setup.bash
@run 1 ros2 run kit_odom odometer

## More threads

While the display is drawn, no tick is handled: `latest tick was 300 ms late`. In {{e3}} you solved this in Python with callback groups. The same tools exist here:

```cpp
rclcpp::executors::MultiThreadedExecutor executor;
```

A **reentrant** group allows its callbacks to run at the same time.

@do In odometer.cpp, change MutuallyExclusive to Reentrant, and SingleThreadedExecutor to MultiThreadedExecutor. Build and run it.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_odom/src/odometer.cpp CallbackGroupType::MutuallyExclusive => CallbackGroupType::Reentrant
@solve sub ~/ros2_ws/src/kit_odom/src/odometer.cpp SingleThreadedExecutor => MultiThreadedExecutor
@key 1 colcon build --packages-select kit_odom
@key 1 ros2 run kit_odom odometer
@hint Each of the two words occurs once in the file.

## Where have the ticks gone?

The ticks are on time now. But look at the numbers: `left 500, right 500, total 499`. Nothing crashed, nothing was logged. The total is simply wrong.

Both wheels run this at the same time:

| Left wheel | Right wheel | `total_` |
|---|---|---|
| reads 41 | | 41 |
| | reads 41 | 41 |
| writes 42 | | 42 |
| | writes 42 | **42** |

@ask Two ticks came in. How many were counted?
- Two
+ One, the other was overwritten
- None
- Three
@why Each side read 41 before the other had written. This is a **data race**. It depends on nanoseconds, so it can stay away on your desk for weeks, and then appear on the robot.

## Let a tool find it

You cannot find a race by looking. ThreadSanitizer watches every access to memory while the program runs. It is switched on when compiling:

```sh
colcon build --cmake-args -DCMAKE_CXX_FLAGS="-fsanitize=thread"
```

@do Build with ThreadSanitizer, run the odometer, and find the line in the report.
@solve stop 1
@run 1 colcon build --cmake-args -DCMAKE_CXX_FLAGS="-fsanitize=thread"
@run 1 ros2 run kit_odom odometer
@deep
The report shows both sides: `Write of size 4 ... by thread T1` and `Previous read ... by thread T2`, each with file and line. Programs run several times slower with it, so it is for testing only. Its sister `-fsanitize=address` finds bad pointers. You will need that one in {{x7}}.
@end

## Lock it

A **mutex** is a key that only one thread can hold. Whoever wants it while it is taken has to wait. `std::lock_guard` takes the key, and gives it back at the end of the block, whatever happens:

```cpp
{
  std::lock_guard<std::mutex> lock(mutex_);
  total_ = total_ + 1;
}
```

@do Give the class a member std::mutex mutex_; and take the lock wherever total_ is read or changed. Then build without the sanitizer and run it.
@hint total_ is used in three places: in on_left, on_right and report.
@hint Put std::lock_guard<std::mutex> lock(mutex_); at the beginning of all three functions.
@hint Build with --cmake-args -DCMAKE_CXX_FLAGS="" to switch the sanitizer off.
@solve stop 1
@solve do lock
@key 1 colcon build --cmake-args -DCMAKE_CXX_FLAGS=""
@key 1 ros2 run kit_odom odometer

## Two keys, two threads

Thread A holds the key for the map and waits for the key to the robot. Thread B holds the key to the robot and waits for the key to the map.

@ask What happens?
- The faster thread wins
+ Both wait forever: a deadlock
- C++ notices it and throws an exception
- One of the locks is released after a second
@why Nobody can give way. The rule against it: always take locks in the same order, or take both at once with `std::scoped_lock lock(map_mutex_, robot_mutex_);`. And hold every lock as briefly as you can.

## The best lock is none

@ask The display needs its own thread. The two wheels do not have to run at the same time. What is the simplest safe solution?
- A mutex for each wheel
+ Both wheels in one mutually exclusive group, the display in another
- One thread for everything
- Three processes
@why ROS then never runs both wheel callbacks at once, and the display no longer blocks them. If the display also reads `total_`, that one place still needs protection, for example with `std::atomic<int>`. First callback groups, then locks: that order saves a lot of trouble.

@recap
- Several threads need a `MultiThreadedExecutor` **and** callback groups that allow it
- A data race: two threads, one variable, at least one writes, no lock
- `-fsanitize=thread` finds it and shows both lines
- `std::lock_guard<std::mutex> lock(mutex_);` at the start of the block
- Same order for all locks. Better: callback groups that make them unnecessary
@end

# x6

A leg, a drone or a fast arm needs its next command every 5 ms. Coming at 6 ms is not "a bit slow". It is a stumble. Real-time does not mean fast. It means: always on time.

## Measure first

`control.cpp` runs a loop 200 times per second. Every second it reports how punctual it was. A cycle counts as late when it starts more than 1 ms after its planned time.

@do Build kit_rt, run the controller and watch the reports.
@run 1 colcon build --packages-select kit_rt
@run 1 source install/setup.bash
@run 1 ros2 run kit_rt control

## What counts

@ask Two controllers. A takes 0.2 ms on average, and once per minute 30 ms. B always takes 2 ms. The loop has 5 ms. Which one do you put into a walking robot?
- A, it is ten times faster
+ B, it is never late
- Neither, only an average below 0.1 ms is real-time
- It makes no difference
@why Averages hide the moment in which the robot falls. In real-time work only the **worst case** counts.

## Do not hold the lock while you work

Once per second, `on_map()` rebuilds a map. That takes 40 ms, and all that time it holds the lock. The control loop wants the same lock to read the speed limit, so it has to wait.

Work without the lock, and take it only to store the result:

```cpp
double limit = slowest_speed_in_new_map();   // 40 ms, nobody has to wait
std::lock_guard<std::mutex> lock(mutex_);
limit_ = limit;                              // a few nanoseconds
```

@do Change on_map() like this. Build, run, and look at the worst case.
@solve stop 1
@solve do lock
@key 1 colcon build --packages-select kit_rt
@key 1 ros2 run kit_rt control
@hint In on_map(), move the line with the lock below the line that does the work.

## Do not wait inside the loop

Still late. The loop asks the gyroscope over a serial cable: `gyro_.read()` waits until an answer has arrived, sometimes 1 ms, sometimes 4.

Let someone else wait. A timer in its own callback group reads the sensor, and leaves the newest value in an `std::atomic<double>`. The loop just takes what is there:

```cpp
gyro_timer_ = create_wall_timer(5ms, [this]() { rate_ = gyro_.read(); }, gyro_group_);
```

The group, the timer and `rate_` are already there. Only the loop does not use them yet.

@do In on_control(), use rate_ instead of gyro_.read(). Build and run.
@solve stop 1
@solve sub ~/ros2_ws/src/kit_rt/src/control.cpp double rate = gyro_.read(); => double rate = rate_;
@key 1 colcon build --packages-select kit_rt
@key 1 ros2 run kit_rt control
@hint In on_control() the line is: double rate = gyro_.read(); The value you want is in rate_.

## Get your memory beforehand

No cycle is late any more. But the worst case is still about half a millisecond, for a few sums. `smooth()` needs room for its numbers, and each cycle creates 3 MB for it and throws them away again. Asking the system for memory takes time, and never the same time.

Create the room once, before the loop starts, and use it again and again.

@do Make room a member of the class, room_, so that on_control() no longer creates it. The worst case has to stay below 0.2 ms.
@hint In the class, below limit_: std::vector<double> room_ = std::vector<double>(400000);
@hint In on_control(), delete the line that creates room, and hand room_ to smooth().
@solve stop 1
@solve do room
@key 1 colcon build --packages-select kit_rt
@key 1 ros2 run kit_rt control

## The rest is the system

Your code is punctual now. On a real computer, other programs still get in the way.

@ask Which of these makes a control loop on a robot more punctual?
- A faster graphics card
+ A real-time kernel, and a high priority for the control thread
- A higher publishing rate
- More RAM
@why With a real-time kernel (PREEMPT_RT), an important thread can interrupt almost everything else, even parts of Linux itself. On Ubuntu you get it with `sudo pro enable realtime-kernel`, free for personal use. ros2_control from {{g2}} then gives its loop a high priority by itself.
@deep
What else belongs to a serious real-time setup: lock the memory with `mlockall`, so that it is never moved to disk. Reserve a processor core for the loop (`isolcpus`). Measure with `cyclictest` for hours, not seconds. And keep safety functions out of ROS: an emergency stop is a wire, not a topic.
@end

@recap
- Real-time means on time, every time. Look at the worst case, not at the average
- In the loop: no waiting for locks, sensors, files or services
- In the loop: no new memory. Create everything before
- Hold locks only to copy a value
- Then a real-time kernel and a high priority
@end

# x7

@report
**Kit's motor driver keeps dying.** `ros2 run kit_motor driver` starts without a complaint. Sooner or later it is gone, with a message like `Segmentation fault` or `Aborted`, and Kit stands still. The colleague who wrote it says: "It compiles. It ran on my desk."

The driver listens to `/cmd_vel` and publishes the speeds of both wheels in rad/s on `/wheel_speeds`. A list of speed corrections can arrive on `/trim`: two numbers, left and right. The package is `kit_motor` in `~/ros2_ws`. There is more than one mistake in it.

What helps: `colcon build --cmake-args -DCMAKE_CXX_FLAGS="-fsanitize=address"` makes a crashing program tell you the line.
@end

## Repair the driver

@goal The driver runs for 5 seconds before the first command arrives
@goal It survives /trim messages of any length, even an empty one
@goal After 20 commands it is still alive, and still says what it did last
@goal The wheel speeds are right: 0.18 m/s straight ahead is 5.0 rad/s for both wheels
@hint Start it and wait. It dies before anybody has sent a command. What does on_timer() do with cmd_ at that moment?
@hint A pointer without a value: if (!cmd_) return; before the first use.
@hint A message comes from outside. Never trust its length: check msg.data.size() before you use [0] and [1].
@hint last_text_ remembers where a text is, not the text itself. When on_cmd() ends, that text is gone. Store it as a std::string.
@hint Wheel speed in rad/s is speed in m/s divided by the radius in metres. The radius is 36 mm. What is 36 / 1000 when both are whole numbers?
@solve do repair
@key 1 colcon build --packages-select kit_motor
@key 1 source install/setup.bash
@key 1 ros2 run kit_motor driver
@solve wait 5500
@key 2 ros2 topic pub --once /trim std_msgs/msg/Float64MultiArray "{data: []}"
@key 2 ros2 topic pub --once /trim std_msgs/msg/Float64MultiArray "{data: [1.0, 1.0]}"
@key 2 ros2 topic pub -r 10 -t 25 /cmd_vel geometry_msgs/msg/Twist "{linear: {x: 0.18}}"
@solve wait 1500

@debrief
Four mistakes, and all of them are typical for C++:

1. **A pointer without a value.** `cmd_->linear` was used before the first command had arrived. A check, or a value to begin with, prevents it.
2. **A list that was too short.** `data[1]` does not ask whether there is an entry 1. Everything that comes from outside can be empty.
3. **A dangling pointer.** `const char *` only remembers a place. When the `std::string` it belonged to was gone, something else was there. This is the nastiest one, because it often seems to work.
4. **A division of whole numbers.** `36 / 1000` is 0, and the speed became infinite.

AddressSanitizer shows the line for the first three. Build with it before you search for a crash by reading.
@end
