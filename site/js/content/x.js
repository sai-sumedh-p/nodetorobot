import { WS, cppPackage, finishWs, rc } from './ws.js';

const quote = (t) => `'${t.replace(/'/g, "'\\''")}'`;
const last = (o) => o.trim().split('\n').at(-1)?.slice(0, 160) || 'nothing';
const ran = (s, prog, re, code = 0) =>
  s.progs().some((r) => r.argv[0] === prog && (r.code === code || code === null) && re.test(r.out));
const compiled = (s, file) =>
  s
    .progs()
    .some(
      (r) => /^(g\+\+|clang\+\+)$/.test(r.argv[0]) && r.argv.some((a) => a.endsWith(file)) && r.code === 0,
    );
// Compiles the learner's file once more with other values in it, out of sight.
const again = (s, name, subs, want) => {
  const src = s.file(`~/cpp/${name}`);
  if (!src) return false;
  let t = src;
  const lines = [];
  for (const [a, b, say] of subs) {
    if (!a.test(t)) {
      s.tell(
        `We also run ${name} with other values, and could not find the line to change. Keep the lines that were there as they were.`,
      );
      return false;
    }
    t = t.replace(a, b);
    lines.push(say || b);
  }
  const o = s.probe(
    `${name}${t}`,
    `mkdir -p /tmp/t; printf '%s' ${quote(t)} > /tmp/t/a.cpp; g++ /tmp/t/a.cpp -o /tmp/t/a > /tmp/t/log 2>&1 && /tmp/t/a`,
  );
  if (o === null) return false;
  if (want(o)) return true;
  s.tell(
    `Right for these values. But we also tried ${lines.map((l) => `\`${l}\``).join(' and ')}, and then it printed \`${last(o)}\`. Let the program work it out.`,
  );
  return false;
};
const openFile = (s, path) => s.sys.emit('edit', { fs: s.fs, path });
const mine = (s, fq) => [...s.g.nodes].find((n) => n.fq === fq && n.proc?.cpp && n.alive !== false) || null;
// What the learner's own nodes have logged since this step began. Text that is
// only printed in a terminal does not count.
const heard = (s) => {
  if (!s.s.heard) {
    s.s.heard = [];
    s.g.on('log', (e) => {
      if (e.node.proc?.cpp) s.s.heard.push({ t: s.now, text: `[${e.node.name}]: ${e.text}\n` });
    });
  }
  return s.s.heard;
};
const logs = (s, re) =>
  heard(s)
    .filter((e) => e.t >= s.s.since)
    .flatMap((e) => [...e.text.matchAll(re)]);
const src = (s, f) => s.file(`~/ros2_ws/src/${f}`) || '';
const bare = (t) => t.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const swap = (s, f, pairs) => {
  let t = src(s, f);
  for (const [a, b] of pairs) {
    if (!t.includes(a)) throw new Error(`'${a}' is not in ${f}`);
    t = t.replace(a, () => b);
  }
  s.write(`~/ros2_ws/src/${f}`, t);
};

// ---- x1 ----
const X1 = {
  'hello.cpp':
    '#include <iostream>\n#include <string>\n\nint main()\n{\n  std::string name = "Kit";\n  std::cout << "Hello, " << name << std::endl;\n  return 0;\n}\n',
  'wheel.cpp':
    '#include <cmath>\n#include <iostream>\n\n// How far a wheel rolls: radius in metres, turns as a whole number.\ndouble distance(double radius, int turns)\n{\n  // Return 2 * M_PI * radius * turns.\n}\n\nint main()\n{\n  std::cout << distance(0.036, 12) << " m" << std::endl;\n  return 0;\n}\n',
  'broken.cpp':
    '#include <iostream>\n\nint main()\n{\n  int battery = "87";\n  std::cout << "battery " << battery << " percent" << std::endl\n  return 0;\n}\n',
  'nearest.cpp':
    '#include <iostream>\n#include <vector>\n\nint main()\n{\n  // Distances of a lidar in metres. 0.0 means that nothing came back.\n  std::vector<double> ranges = {1.25, 0.0, 0.84, 0.31, 2.4, 0.05, 0.97};\n  double nearest = 100.0;\n\n  // Go through ranges and keep the smallest good one in nearest.\n\n  std::cout << "nearest: " << nearest << std::endl;\n  return 0;\n}\n',
};
// ---- x2 ----
const BEACON = `#include <chrono>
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
    // 1. Create the publisher and the timer.
  }

private:
  void send()
  {
    // 2. Make a message, fill in data, and publish it.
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
`;
// Does a file of a package compile? Tells the learner the first error.
const builds = (s, f, extra = '') => {
  const t = src(s, f);
  const o = s.probe(
    `c${f}${t}`,
    `source /opt/ros/lyrical/setup.bash; mkdir -p /tmp/t; printf '%s' ${quote(t)} > /tmp/t/b.cpp; g++ ${extra} -c /tmp/t/b.cpp -o /tmp/t/b.o && echo compiles`,
  );
  if (o === null) return false;
  if (/^compiles$/m.test(o)) return true;
  const e = /b\.cpp:(\d+):\d+: error: (.*)/.exec(o);
  s.tell(
    `It does not compile yet. ${e ? `Line ${e[1]}: \`${e[2]}\`` : 'Look for a missing semicolon or bracket.'}`,
  );
  return false;
};

// ---- x3 ----
const WATCHER = `#include <chrono>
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
    // Subscribe to "image" here. Each picture goes to on_image().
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
`;
const PIPELINE = `#include <chrono>
#include <memory>
#include <utility>

#include "rclcpp/rclcpp.hpp"
#include "sensor_msgs/msg/image.hpp"

using namespace std::chrono_literals;
using sensor_msgs::msg::Image;

// Sends a picture twice per second.
class Camera : public rclcpp::Node
{
public:
  explicit Camera(const rclcpp::NodeOptions & options) : Node("camera", options)
  {
    pub_ = create_publisher<Image>("picture", 10);
    timer_ = create_wall_timer(500ms, [this]() { send(); });
  }

private:
  void send()
  {
    auto image = std::make_unique<Image>();
    image->width = 1280;
    image->height = 720;
    image->encoding = "rgb8";
    image->step = 3 * image->width;
    image->data.resize(image->step * image->height);
    RCLCPP_INFO(get_logger(), "sent     the picture at %p", static_cast<void *>(image.get()));
    pub_->publish(*image);
  }

  rclcpp::Publisher<Image>::SharedPtr pub_;
  rclcpp::TimerBase::SharedPtr timer_;
};

// Only says where the picture lies that it was given.
class Viewer : public rclcpp::Node
{
public:
  explicit Viewer(const rclcpp::NodeOptions & options) : Node("viewer", options)
  {
    sub_ = create_subscription<Image>("picture", 10, [this](Image::ConstSharedPtr msg) {
      RCLCPP_INFO(get_logger(), "received the picture at %p", static_cast<const void *>(msg.get()));
    });
  }

private:
  rclcpp::Subscription<Image>::SharedPtr sub_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto options = rclcpp::NodeOptions().use_intra_process_comms(false);
  auto camera = std::make_shared<Camera>(options);
  auto viewer = std::make_shared<Viewer>(options);
  rclcpp::executors::SingleThreadedExecutor executor;
  executor.add_node(camera);
  executor.add_node(viewer);
  executor.spin();
  rclcpp::shutdown();
  return 0;
}
`;
// A camera that sends grey pictures with a slowly changing brightness.
const camera = async (p) => {
  const { rosContext } = await import('../engine/machine.js');
  const n = rosContext(p).node('front_camera', { lang: 'cpp' });
  const pub = n.pub('image', 'sensor_msgs/msg/Image', { reliability: 'reliable', depth: 2 });
  let k = 0;
  n.timer(250, () => {
    const data = new Uint8Array(1280 * 720 * 3).fill(110 + Math.round(20 * Math.sin(k++ / 5)));
    pub.publish({
      header: { stamp: p.sys.sched.stamp(), frame_id: 'camera' },
      height: 720,
      width: 1280,
      encoding: 'rgb8',
      is_bigendian: 0,
      step: 3840,
      data,
    });
  });
  return p.forever();
};
const took = (s) => logs(s, /took ([\d.]+) ms/g).map((m) => Number(m[1]));
const places = (s) => {
  const a = logs(s, /\[(camera|viewer)\]: (?:sent|received)\s+the picture at (0x[0-9a-f]+)/g).map((m) => [
    m[1],
    m[2],
  ]);
  const out = [];
  for (let i = 1; i < a.length; i++)
    if (a[i - 1][0] === 'camera' && a[i][0] === 'viewer') out.push(a[i - 1][1] === a[i][1]);
  return out;
};

// ---- x4 ----
const LIMITER_H = `#pragma once

#include <memory>
#include <vector>

#include "geometry_msgs/msg/twist.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_srvs/srv/set_bool.hpp"

// Passes speed commands on, but never faster than max_speed.
class Limiter : public rclcpp::Node
{
public:
  Limiter();

private:
  void on_cmd(const geometry_msgs::msg::Twist & msg);
  rcl_interfaces::msg::SetParametersResult on_params(const std::vector<rclcpp::Parameter> & params);
  void on_enable(
    const std::shared_ptr<std_srvs::srv::SetBool::Request> request,
    std::shared_ptr<std_srvs::srv::SetBool::Response> response);

  double max_speed_ = 1.0;
  bool enabled_ = true;
  rclcpp::Subscription<geometry_msgs::msg::Twist>::SharedPtr sub_;
  rclcpp::Publisher<geometry_msgs::msg::Twist>::SharedPtr pub_;
  rclcpp::Service<std_srvs::srv::SetBool>::SharedPtr service_;
  OnSetParametersCallbackHandle::SharedPtr on_set_;
};
`;
const LIMITER = `#include "kit_drive/limiter.hpp"

#include "kit_drive/limit.hpp"

using std::placeholders::_1;
using std::placeholders::_2;

Limiter::Limiter() : Node("limiter")
{
  // 1. Declare the parameter max_speed here.
  pub_ = create_publisher<geometry_msgs::msg::Twist>("/turtle1/cmd_vel", 10);
  sub_ = create_subscription<geometry_msgs::msg::Twist>(
    "cmd_vel_in", 10, std::bind(&Limiter::on_cmd, this, _1));
  service_ = create_service<std_srvs::srv::SetBool>(
    "~/enable", std::bind(&Limiter::on_enable, this, _1, _2));
  on_set_ = add_on_set_parameters_callback(std::bind(&Limiter::on_params, this, _1));
  RCLCPP_INFO(get_logger(), "ready, at most %.2f m/s", max_speed_);
}

void Limiter::on_cmd(const geometry_msgs::msg::Twist & msg)
{
  geometry_msgs::msg::Twist out;
  if (enabled_) {
    out.linear.x = limit(msg.linear.x, max_speed_);
    out.angular.z = msg.angular.z;
  }
  pub_->publish(out);
}

rcl_interfaces::msg::SetParametersResult Limiter::on_params(
  const std::vector<rclcpp::Parameter> & params)
{
  // 2. Check the new value and store it.
  (void)params;
  rcl_interfaces::msg::SetParametersResult result;
  result.successful = true;
  return result;
}

void Limiter::on_enable(
  const std::shared_ptr<std_srvs::srv::SetBool::Request> request,
  std::shared_ptr<std_srvs::srv::SetBool::Response> response)
{
  // 3. Store request->data in enabled_, and set response->success.
  response->message = request->data ? "driving allowed" : "stopped";
}
`;
const ON_PARAMS = [
  '  // 2. Check the new value and store it.\n  (void)params;\n  rcl_interfaces::msg::SetParametersResult result;\n  result.successful = true;\n  return result;\n',
  '  rcl_interfaces::msg::SetParametersResult result;\n  result.successful = true;\n  for (const auto & p : params) {\n    if (p.get_name() == "max_speed") {\n      if (p.as_double() < 0) {\n        result.successful = false;\n        result.reason = "max_speed must not be negative";\n      } else {\n        max_speed_ = p.as_double();\n      }\n    }\n  }\n  return result;\n',
];
const LIMIT_H =
  '#pragma once\n\n#include <algorithm>\n\n// Keeps a speed within the limit, in both directions.\ninline double limit(double value, double max)\n{\n  return std::min(value, max);\n}\n';
const LIMIT_T =
  '#include <gtest/gtest.h>\n\n#include "kit_drive/limit.hpp"\n\nTEST(Limit, KeepsSlowSpeeds) { EXPECT_DOUBLE_EQ(limit(0.3, 1.0), 0.3); }\n\nTEST(Limit, StopsAtTheLimit) { EXPECT_DOUBLE_EQ(limit(5.0, 1.0), 1.0); }\n\nTEST(Limit, WorksBackwardsToo) { EXPECT_DOUBLE_EQ(limit(-5.0, 1.0), -1.0); }\n';
const DRIVE_CMAKE = `cmake_minimum_required(VERSION 3.20)
project(kit_drive)

if(CMAKE_COMPILER_IS_GNUCXX OR CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  add_compile_options(-Wall -Wextra -Wpedantic)
endif()

find_package(ament_cmake REQUIRED)
find_package(rclcpp REQUIRED)
find_package(geometry_msgs REQUIRED)
find_package(std_srvs REQUIRED)

# One program, made from two files.
add_executable(limiter src/main.cpp src/limiter.cpp)
target_include_directories(limiter PUBLIC include)
target_link_libraries(limiter PUBLIC
  rclcpp::rclcpp geometry_msgs::geometry_msgs std_srvs::std_srvs)

install(TARGETS limiter DESTINATION lib/\${PROJECT_NAME})

if(BUILD_TESTING)
  find_package(ament_cmake_gtest REQUIRED)
  ament_add_gtest(test_limit test/test_limit.cpp)
  target_include_directories(test_limit PRIVATE include)
endif()

ament_package()
`;
const MAIN = (cls, h) =>
  `#include "${h}"\n\nint main(int argc, char ** argv)\n{\n  rclcpp::init(argc, argv);\n  rclcpp::spin(std::make_shared<${cls}>());\n  rclcpp::shutdown();\n  return 0;\n}\n`;
const drive = (s) => {
  if (s.s.outs) return s.s.outs;
  s.s.outs = [];
  s.g.tap('/turtle1/cmd_vel', (m, e) => {
    s.s.outs.push({ x: m.linear.x, z: m.angular.z, t: s.now, cpp: !!(e?.node || e?.pub?.node)?.proc?.cpp });
  });
  s.s.ins = [];
  s.g.tap('/cmd_vel_in', (m) => {
    s.s.ins.push({ x: m.linear.x, z: m.angular.z, t: s.now });
  });
  return s.s.outs;
};
// The last command that came in during this step, and what went out for it.
const pair = (s) => {
  drive(s);
  const i = s.s.ins.findLast((m) => m.t >= s.s.since);
  const o = i && s.s.outs.find((m) => m.t >= i.t);
  return o ? [i, o] : null;
};

// ---- x5 ----
const ODOMETER = `#include <atomic>
#include <chrono>
#include <memory>
#include <mutex>
#include <thread>

#include "kit_odom/slow.hpp"
#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class Odometer : public rclcpp::Node
{
public:
  Odometer() : Node("odometer")
  {
    group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);
    left_timer_ = create_wall_timer(2ms, [this]() { on_left(); }, group_);
    right_timer_ = create_wall_timer(2ms, [this]() { on_right(); }, group_);
    display_timer_ = create_wall_timer(1s, [this]() { on_display(); }, group_);
  }

private:
  // Each wheel reports one tick every 2 ms.
  void on_left()
  {
    left_++;
    total_ = plus_one(total_);
    clock_.tick();
  }

  void on_right()
  {
    right_++;
    total_ = plus_one(total_);
  }

  void on_display()
  {
    report();
    std::this_thread::sleep_for(300ms);  // drawing takes a while
  }

  void report()
  {
    RCLCPP_INFO(
      get_logger(), "left %d, right %d, total %d, latest tick was %.0f ms late",
      left_.load(), right_.load(), total_, clock_.worst_ms());
  }

  int total_ = 0;
  std::atomic<int> left_ = 0;
  std::atomic<int> right_ = 0;
  Lateness clock_;
  rclcpp::CallbackGroup::SharedPtr group_;
  rclcpp::TimerBase::SharedPtr left_timer_, right_timer_, display_timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<Odometer>();
  rclcpp::executors::SingleThreadedExecutor executor;
  executor.add_node(node);
  executor.spin();
  rclcpp::shutdown();
  return 0;
}
`;
const SLOW_H = `#pragma once

#include <atomic>
#include <chrono>
#include <thread>

// Adds one, slowly. On a real robot this takes a few nanoseconds, and a data
// race may need weeks to show itself. Here you do not have to wait that long.
inline int plus_one(int x)
{
  std::this_thread::sleep_for(std::chrono::microseconds(50));
  return x + 1;
}

// Measures how late the ticks of one wheel are handled.
class Lateness
{
public:
  void tick()
  {
    using namespace std::chrono;
    int64_t now = duration_cast<microseconds>(steady_clock::now().time_since_epoch()).count();
    int64_t before = last_.exchange(now);
    if (before != 0 && now - before - 2000 > worst_) {
      worst_ = now - before - 2000;
    }
  }
  // The worst since the last call.
  double worst_ms() { return worst_.exchange(0) / 1000.0; }

private:
  std::atomic<int64_t> last_ = 0;
  std::atomic<int64_t> worst_ = 0;
};
`;
const counts = (s) =>
  logs(s, /left (\d+), right (\d+), total (\d+), latest tick was (\d+) ms late/g).map((m) => ({
    l: +m[1],
    r: +m[2],
    t: +m[3],
    late: +m[4],
  }));

// ---- x6 ----
const CONTROL = `#include <algorithm>
#include <atomic>
#include <chrono>
#include <memory>
#include <mutex>
#include <vector>

#include "kit_rt/helpers.hpp"
#include "rclcpp/rclcpp.hpp"

using namespace std::chrono_literals;

class Control : public rclcpp::Node
{
public:
  Control() : Node("control")
  {
    control_group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);
    gyro_group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);
    map_group_ = create_callback_group(rclcpp::CallbackGroupType::MutuallyExclusive);

    control_timer_ = create_wall_timer(5ms, [this]() { on_control(); }, control_group_);
    gyro_timer_ = create_wall_timer(5ms, [this]() { rate_ = gyro_.read(); }, gyro_group_);
    map_timer_ = create_wall_timer(1s, [this]() { on_map(); }, map_group_);
    report_timer_ = create_wall_timer(1s, [this]() {
      RCLCPP_INFO(get_logger(), "%s", watch_.report().c_str());
    }, map_group_);
  }

private:
  // The control loop: 200 times per second, and never late.
  void on_control()
  {
    watch_.begin();
    double limit = 0;
    {
      std::lock_guard<std::mutex> lock(mutex_);
      limit = limit_;
    }
    double rate = gyro_.read();
    std::vector<double> room(400000);
    command_ = std::clamp(smooth(room, rate), -limit, limit);
    watch_.end();
  }

  // Works out how fast Kit may drive. The map tells where it is narrow.
  void on_map()
  {
    std::lock_guard<std::mutex> lock(mutex_);
    double limit = slowest_speed_in_new_map();
    limit_ = limit;
  }

  std::mutex mutex_;
  double limit_ = 1.0;
  double command_ = 0.0;
  std::atomic<double> rate_ = 0.0;
  Gyro gyro_;
  Punctuality watch_{5ms};
  rclcpp::CallbackGroup::SharedPtr control_group_, gyro_group_, map_group_;
  rclcpp::TimerBase::SharedPtr control_timer_, gyro_timer_, map_timer_, report_timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = std::make_shared<Control>();
  rclcpp::executors::MultiThreadedExecutor executor;
  executor.add_node(node);
  executor.spin();
  rclcpp::shutdown();
  return 0;
}
`;
const HELPERS_H = `#pragma once

#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>

// Stands for a gyroscope at the end of a serial cable. read() asks, and waits
// for the answer. That takes 1 to 4 ms.
class Gyro
{
public:
  double read()
  {
    int n = n_++;
    std::this_thread::sleep_for(std::chrono::microseconds(1000 + (n * 37 % 100) * 30));
    return 0.2 * std::sin(n * 0.01);
  }

private:
  std::atomic<int> n_ = 0;
};

// Takes 40 ms: goes through the whole map.
inline double slowest_speed_in_new_map()
{
  std::this_thread::sleep_for(std::chrono::milliseconds(40));
  return 0.8;
}

// Calms the readings of the gyroscope. It needs room for its numbers.
inline double smooth(std::vector<double> & room, double rate)
{
  size_t n = room.size();
  room[0] = rate;
  double sum = 0;
  for (size_t i = 0; i < 8; i++) {
    sum += room[i * (n / 8)];
  }
  return -2.0 * (rate + sum / 8);
}

// Compares the end of each cycle with its plan.
class Punctuality
{
public:
  explicit Punctuality(std::chrono::nanoseconds period) : period_(period) {}
  void begin()
  {
    auto now = std::chrono::steady_clock::now();
    if (cycles_ == 0 && first_ == std::chrono::steady_clock::time_point()) {
      first_ = now;
    }
    // A cycle belongs to the plan it is nearest to.
    plan_ = first_ + (now - first_ + std::chrono::microseconds(500)) / period_ * period_;
  }
  void end()
  {
    std::chrono::duration<double, std::milli> after = std::chrono::steady_clock::now() - plan_;
    cycles_++;
    if (after.count() > 1.0) {
      late_++;
    }
    if (after.count() > worst_) {
      worst_ = after.count();
    }
  }
  std::string report()
  {
    char text[80];
    std::snprintf(text, sizeof text, "%d cycles, %d late, worst %.2f ms", cycles_.exchange(0), late_.exchange(0), worst_.exchange(0.0));
    return text;
  }

private:
  std::chrono::nanoseconds period_;
  std::chrono::steady_clock::time_point first_, plan_;
  std::atomic<int> cycles_ = 0, late_ = 0;
  std::atomic<double> worst_ = 0.0;
};
`;
const worst = (s) =>
  logs(s, /(\d+) cycles, (\d+) late, worst ([\d.]+) ms/g)
    .map((m) => ({ n: +m[1], late: +m[2], ms: +m[3] }))
    .slice(1);

// ---- x7 ----
const DRIVER = `#include <chrono>
#include <memory>
#include <string>

#include "geometry_msgs/msg/twist.hpp"
#include "rclcpp/rclcpp.hpp"
#include "std_msgs/msg/float64_multi_array.hpp"

using namespace std::chrono_literals;
using geometry_msgs::msg::Twist;
using std_msgs::msg::Float64MultiArray;

constexpr int RADIUS_MM = 36;      // radius of the wheels
constexpr double BASE = 0.16;      // distance between them in metres

class Driver : public rclcpp::Node
{
public:
  Driver() : Node("driver")
  {
    cmd_sub_ = create_subscription<Twist>(
      "/cmd_vel", 10, [this](Twist::ConstSharedPtr msg) { on_cmd(msg); });
    trim_sub_ = create_subscription<Float64MultiArray>(
      "/trim", 10, [this](const Float64MultiArray & msg) { on_trim(msg); });
    speeds_pub_ = create_publisher<Float64MultiArray>("/wheel_speeds", 10);
    timer_ = create_wall_timer(50ms, [this]() { on_timer(); });
    status_timer_ = create_wall_timer(1s, [this]() { on_status(); });
    RCLCPP_INFO(get_logger(), "motor driver ready");
  }

private:
  void on_cmd(Twist::ConstSharedPtr msg)
  {
    cmd_ = msg;
    std::string text = "forward " + std::to_string(msg->linear.x) + " m/s, turning " +
      std::to_string(msg->angular.z) + " rad/s";
    last_text_ = text.c_str();
  }

  // Small corrections for the left and the right wheel.
  void on_trim(const Float64MultiArray & msg)
  {
    trim_left_ = msg.data[0];
    trim_right_ = msg.data[1];
  }

  void on_timer()
  {
    double v = cmd_->linear.x;
    double w = cmd_->angular.z;
    Float64MultiArray out;
    out.data.push_back(to_rad(v - w * BASE / 2) * trim_left_);
    out.data.push_back(to_rad(v + w * BASE / 2) * trim_right_);
    speeds_pub_->publish(out);
  }

  void on_status() { RCLCPP_INFO(get_logger(), "last command: %s", last_text_); }

  // Speed of the rim in m/s to speed of the wheel in rad/s.
  double to_rad(double speed) const { return speed / radius_; }

  const double radius_ = RADIUS_MM / 1000;
  double trim_left_ = 1.0;
  double trim_right_ = 1.0;
  Twist::ConstSharedPtr cmd_;
  const char * last_text_ = "none yet";
  rclcpp::Subscription<Twist>::SharedPtr cmd_sub_;
  rclcpp::Subscription<Float64MultiArray>::SharedPtr trim_sub_;
  rclcpp::Publisher<Float64MultiArray>::SharedPtr speeds_pub_;
  rclcpp::TimerBase::SharedPtr timer_, status_timer_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<Driver>());
  rclcpp::shutdown();
  return 0;
}
`;
const boss = (s) => {
  if (s.s.boss) return s.s.boss;
  const b = (s.s.boss = { cmds: 0, first: null, empty: null, short: 0, speeds: null });
  const driver = () => mine(s, '/driver');
  s.g.tap('/cmd_vel', (m) => {
    b.first ??= s.now;
    if (driver()) b.cmds++;
    b.cmd = { v: m.linear.x, w: m.angular.z, t: s.now };
  });
  s.g.tap('/trim', (m) => {
    const d = driver();
    if (d && m.data.length === 0) b.empty = { t: s.now, pid: d.proc.pid };
    if (m.data.length >= 2) b.trim = [...m.data];
  });
  s.g.tap('/wheel_speeds', (m) => {
    b.speeds = { d: [...m.data], t: s.now };
  });
  return b;
};

const lab = (o) => ({
  cpp: true,
  keep: true,
  views: ['files'],
  ...o,
  async setup(s) {
    heard(s);
    await o.setup(s);
  },
});
const W = (f) => `~/ros2_ws/src/${f}`;
export default {
  x1: lab({
    sourced: false,
    tabs: ['files'],
    open: '~/cpp/hello.cpp',
    setup(s) {
      for (const [n, t] of Object.entries(X1)) s.write(`~/cpp/${n}`, t);
      s.write('~/.bashrc', 'cd ~/cpp\n');
    },
    steps: [
      {
        check: (s) =>
          compiled(s, 'hello.cpp') &&
          s.progs().some((r) => /hello$/.test(r.argv[0]) && r.code === 0 && /^Hello, /m.test(r.out)),
      },
      {},
      {
        check: (s) =>
          ran(s, './wheel', /^2\.7143\d* m$/m) &&
          again(s, 'wheel.cpp', [[/distance\(0\.036, 12\)/, 'distance(0.05, 10)']], (o) =>
            /^3\.14159\d* m$/m.test(o),
          ),
      },
      { check: (s) => ran(s, './broken', /^battery 87 percent$/m) },
      {},
      {
        check: (s) =>
          ran(s, './nearest', /^nearest: 0\.31$/m) &&
          again(
            s,
            'nearest.cpp',
            [[/\{1\.25,[^}]*\}/, '{0.1, 3.5, 0.02, 0.77, 0.9}', 'other distances']],
            (o) => /^nearest: 0\.77$/m.test(o),
          ),
      },
    ],
  }),
  x2: lab({
    terms: 2,
    views: ['files', 'graph'],
    setup(s) {
      finishWs(s);
      s.write(`${WS}/src/.keep`, '');
      rc(s);
    },
    steps: [
      {
        check: (s) =>
          s.fs.isFile(`${WS}/src/kit_cpp/CMakeLists.txt`) &&
          /ament_cmake/.test(src(s, 'kit_cpp/package.xml')),
      },
      {},
      {
        begin(s) {
          if (!src(s, 'kit_cpp/src/beacon.cpp')) s.write(W('kit_cpp/src/beacon.cpp'), BEACON);
          openFile(s, `${WS}/src/kit_cpp/src/beacon.cpp`);
        },
        check: (s) => {
          const t = bare(src(s, 'kit_cpp/src/beacon.cpp'));
          return (
            /create_publisher\s*</.test(t) &&
            /create_(wall_)?timer\s*\(/.test(t) &&
            /publish\s*\(/.test(t) &&
            builds(s, 'kit_cpp/src/beacon.cpp')
          );
        },
      },
      {
        begin(s) {
          openFile(s, `${WS}/src/kit_cpp/CMakeLists.txt`);
        },
        check: (s) => {
          const t = src(s, 'kit_cpp/CMakeLists.txt').replace(/#.*$/gm, '');
          return (
            /add_executable\s*\(\s*beacon\s+src\/beacon\.cpp/.test(t) &&
            /target_link_libraries\s*\(\s*beacon[^)]*rclcpp/.test(t) &&
            /target_link_libraries\s*\(\s*beacon[^)]*std_msgs/.test(t) &&
            /install\s*\(\s*TARGETS\s+beacon/.test(t)
          );
        },
      },
      {
        check: (s) => {
          const n = mine(s, '/beacon');
          return !!n && s.pubs('/beacon').some((p) => p.node === n && p.count > 0);
        },
      },
      { check: (s) => s.flows('/beacon') && s.saw(/data: .*Kit|data: \S/) },
      {
        check: (s) =>
          !!mine(s, '/beacon') &&
          s.now - mine(s, '/beacon').born > 1500 &&
          s.rate('/beacon') > 4.4 &&
          s.rate('/beacon') < 6,
      },
      {},
    ],
  }),
  x3: lab({
    terms: 2,
    views: ['files', 'graph'],
    open: W('kit_cam/src/watcher.cpp'),
    async setup(s) {
      cppPackage(s, 'kit_cam', {
        deps: ['rclcpp', 'sensor_msgs'],
        execs: { watcher: 'src/watcher.cpp', pipeline: 'src/pipeline.cpp' },
        files: { 'src/watcher.cpp': WATCHER, 'src/pipeline.cpp': PIPELINE },
      });
      finishWs(s);
      rc(s);
      s.sys.addPackage({ name: 'kit_camera', desc: 'A camera for this lesson.', execs: { camera } });
      await s.background('ros2 run kit_camera camera');
    },
    steps: [
      { check: (s) => !!mine(s, '/watcher') && took(s).length > 1 },
      {},
      {
        check: (s) =>
          !!mine(s, '/watcher') &&
          took(s).length > 2 &&
          took(s)
            .slice(-2)
            .every((x) => x < 0.1) &&
          !/brightness\s*\(\s*(const\s+)?sensor_msgs::msg::Image\s+\w+\s*\)/.test(
            bare(src(s, 'kit_cam/src/watcher.cpp')),
          ),
      },
      {
        begin(s) {
          openFile(s, `${WS}/src/kit_cam/src/pipeline.cpp`);
        },
        check: (s) => !!mine(s, '/viewer') && places(s).length > 1,
      },
      { check: (s) => !!mine(s, '/viewer') && places(s).length > 1 && places(s).slice(-2).every(Boolean) },
      {},
    ],
  }),
  x4: lab({
    terms: 2,
    tabs: ['files', 'robot', 'graph', 'log'],
    views: ['files', 'robot'],
    open: W('kit_drive/src/limiter.cpp'),
    async setup(s) {
      cppPackage(s, 'kit_drive', {
        deps: ['rclcpp', 'geometry_msgs', 'std_srvs'],
        files: {
          'src/limiter.cpp': LIMITER,
          'src/main.cpp': MAIN('Limiter', 'kit_drive/limiter.hpp'),
          'include/kit_drive/limiter.hpp': LIMITER_H,
          'include/kit_drive/limit.hpp': LIMIT_H,
          'test/test_limit.cpp': LIMIT_T,
          'CMakeLists.txt': DRIVE_CMAKE,
        },
      });
      finishWs(s);
      rc(s);
      await s.background('ros2 run turtlesim turtlesim_node');
      drive(s);
    },
    steps: [
      {
        check: (s) => {
          const n = mine(s, '/limiter');
          return !!n && n.params.get('max_speed')?.v === 0.5 && n.params.get('max_speed')?.t === 'double';
        },
      },
      {
        check: (s) => {
          const p = pair(s);
          const n = mine(s, '/limiter');
          return !!p && !!n && p[0].x > 1 && Math.abs(p[1].x - n.params.get('max_speed')?.v) < 1e-9;
        },
      },
      {
        acts: { params: (s) => swap(s, 'kit_drive/src/limiter.cpp', [ON_PARAMS]) },
        check: (s) => {
          const n = mine(s, '/limiter');
          if (!n) return false;
          const bad = s.saw(/Setting parameter failed: ?.*\S/);
          if (!bad || n.params.get('max_speed')?.v !== 2) return false;
          const b = (s.mem.b ??= {});
          if (!b.sent) {
            b.sent = s.now;
            void s.background(
              "ros2 topic pub --once /cmd_vel_in geometry_msgs/msg/Twist '{linear: {x: 7.0}}'",
              { wait: 0 },
            );
            return false;
          }
          const p = pair(s);
          if (!p || s.now - b.sent < 800) return false;
          if (Math.abs(p[1].x - 2) < 1e-9) return true;
          s.tell(
            'The new value is accepted, but the limiter still uses the old one. Store it: `max_speed_ = p.as_double();`',
          );
          return false;
        },
      },
      {
        check: (s) => {
          const n = mine(s, '/limiter');
          if (!n || !s.saw(/success=True/i)) return false;
          const b = (s.mem.b ??= {});
          if (!b.sent) {
            b.sent = s.now;
            void s.background(
              "ros2 topic pub --once /cmd_vel_in geometry_msgs/msg/Twist '{linear: {x: 1.5}}'",
              { wait: 0 },
            );
            return false;
          }
          const p = pair(s);
          return !!p && p[0].x === 1.5 && p[1].x === 0;
        },
      },
      {},
      { check: (s) => testsPass(s) && builtLimit(s) },
    ],
  }),
  x5: lab({
    terms: 2,
    views: ['files'],
    open: W('kit_odom/src/odometer.cpp'),
    setup(s) {
      cppPackage(s, 'kit_odom', {
        deps: ['rclcpp'],
        execs: { odometer: 'src/odometer.cpp' },
        more: 'target_include_directories(odometer PUBLIC include)\n',
        files: { 'src/odometer.cpp': ODOMETER, 'include/kit_odom/slow.hpp': SLOW_H },
      });
      finishWs(s);
      rc(s);
    },
    steps: [
      { check: (s) => !!mine(s, '/odometer') && counts(s).length > 2 && counts(s).at(-1).late > 200 },
      {
        check: (s) =>
          !!mine(s, '/odometer') &&
          counts(s).length > 2 &&
          counts(s)
            .slice(-2)
            .every((c) => c.late < 50),
      },
      {},
      { check: (s) => s.saw(/ThreadSanitizer: data race[\s\S]*odometer\.cpp:\d+/) },
      {
        acts: {
          lock: (s) => {
            swap(s, 'kit_odom/src/odometer.cpp', [
              ['    left_++;\n', '    std::lock_guard<std::mutex> lock(mutex_);\n    left_++;\n'],
              ['    right_++;\n', '    std::lock_guard<std::mutex> lock(mutex_);\n    right_++;\n'],
              [
                '  void report()\n  {\n',
                '  void report()\n  {\n    std::lock_guard<std::mutex> lock(mutex_);\n',
              ],
              ['  int total_ = 0;\n', '  int total_ = 0;\n  std::mutex mutex_;\n'],
            ]);
          },
        },
        check: (s) => {
          const c = counts(s).slice(-3);
          if (!mine(s, '/odometer') || c.length < 3 || mine(s, '/odometer').proc.sanitize) return false;
          if (c.every((x) => Math.abs(x.l + x.r - x.t) <= 2 && x.late < 50 && x.l > 400)) {
            if (
              !/lock_guard|scoped_lock|unique_lock|\.lock\s*\(|atomic\s*<\s*int\s*>\s+total_/.test(
                bare(src(s, 'kit_odom/src/odometer.cpp')),
              )
            )
              return false;
            return true;
          }
          if (c.every((x) => x.late >= 200))
            s.tell(
              'The total is right, but the ticks are late again. Is the lock held while the display is drawn? Take it in `report()`, not in `on_display()`.',
            );
          return false;
        },
      },
      {},
      {},
    ],
  }),
  x6: lab({
    terms: 2,
    views: ['files'],
    open: W('kit_rt/src/control.cpp'),
    setup(s) {
      cppPackage(s, 'kit_rt', {
        deps: ['rclcpp'],
        execs: { control: 'src/control.cpp' },
        more: 'target_include_directories(control PUBLIC include)\n',
        files: { 'src/control.cpp': CONTROL, 'include/kit_rt/helpers.hpp': HELPERS_H },
      });
      finishWs(s);
      rc(s);
    },
    steps: [
      { check: (s) => !!mine(s, '/control') && worst(s).length > 1 && worst(s).at(-1).ms > 5 },
      {},
      {
        acts: {
          lock: (s) =>
            swap(s, 'kit_rt/src/control.cpp', [
              [
                '    std::lock_guard<std::mutex> lock(mutex_);\n    double limit = slowest_speed_in_new_map();\n',
                '    double limit = slowest_speed_in_new_map();\n    std::lock_guard<std::mutex> lock(mutex_);\n',
              ],
            ]),
        },
        check: (s) => {
          const w = worst(s).slice(-2);
          return (
            !!mine(s, '/control') &&
            w.length > 1 &&
            w.every((x) => x.ms < 8) &&
            honest(
              s,
              'slowest_speed_in_new_map',
              'lock_guard|scoped_lock|unique_lock|atomic<double>\\s+limit_',
            )
          );
        },
      },
      {
        check: (s) => {
          const w = worst(s).slice(-2);
          return (
            !!mine(s, '/control') &&
            w.length > 1 &&
            w.every((x) => x.ms < 1 && x.n > 180) &&
            honest(s, 'gyro_\\.read', 'rate_')
          );
        },
      },
      {
        acts: {
          room: (s) =>
            swap(s, 'kit_rt/src/control.cpp', [
              ['    std::vector<double> room(400000);\n', ''],
              ['smooth(room, rate)', 'smooth(room_, rate)'],
              [
                '  double limit_ = 1.0;\n',
                '  double limit_ = 1.0;\n  std::vector<double> room_ = std::vector<double>(400000);\n',
              ],
            ]),
        },
        check: (s) => {
          const w = worst(s).slice(-3);
          return (
            !!mine(s, '/control') &&
            w.length > 2 &&
            w.every((x) => x.ms < 0.2 && x.n > 180) &&
            honest(s, 'smooth\\s*\\(', 'slowest_speed_in_new_map')
          );
        },
      },
      {},
    ],
  }),
  x7: lab({
    boss: true,
    terms: 2,
    views: ['files', 'log'],
    open: W('kit_motor/src/driver.cpp'),
    setup(s) {
      cppPackage(s, 'kit_motor', {
        deps: ['rclcpp', 'geometry_msgs', 'std_msgs'],
        execs: { driver: 'src/driver.cpp' },
        files: { 'src/driver.cpp': DRIVER },
      });
      finishWs(s);
      rc(s);
      boss(s);
    },
    steps: [
      {
        acts: {
          repair: (s) =>
            swap(s, 'kit_motor/src/driver.cpp', [
              [
                '  void on_timer()\n  {\n',
                '  void on_timer()\n  {\n    if (!cmd_) {\n      return;\n    }\n',
              ],
              [
                '    trim_left_ = msg.data[0];\n',
                '    if (msg.data.size() < 2) {\n      RCLCPP_WARN(get_logger(), "a trim needs two numbers, not %zu", msg.data.size());\n      return;\n    }\n    trim_left_ = msg.data[0];\n',
              ],
              ['    std::string text = "forward "', '    last_text_ = "forward "'],
              ['    last_text_ = text.c_str();\n', ''],
              ['  const char * last_text_ =', '  std::string last_text_ ='],
              ['last command: %s", last_text_);', 'last command: %s", last_text_.c_str());'],
              ['RADIUS_MM / 1000;', 'RADIUS_MM / 1000.0;'],
            ]),
        },
        checks: [
          {
            ok: (s) => {
              const n = mine(s, '/driver');
              const b = boss(s);
              return !!n && s.now - n.born > 5000 && (b.first === null || b.first - n.born > 5000);
            },
          },
          {
            ok: (s) => {
              const n = mine(s, '/driver');
              const b = boss(s);
              return !!n && !!b.empty && b.empty.pid === n.proc.pid && s.now - b.empty.t > 600;
            },
          },
          {
            ok: (s) => {
              const n = mine(s, '/driver');
              const b = boss(s);
              if (!n || b.cmds < 20 || !b.cmd) return false;
              const l = logs(s, /last command: (.*)/g).at(-1)?.[1] || '';
              return l.includes(b.cmd.v.toFixed(2)) && s.now - n.born > 2000;
            },
          },
          {
            ok: (s) => {
              const n = mine(s, '/driver');
              const b = boss(s);
              if (!n || !b.cmd || !b.speeds || b.speeds.t - b.cmd.t < 40 || b.cmd.v < 0.05) return false;
              const [a, c] = b.trim || [1, 1];
              const w = (k) => (b.cmd.v + (k * b.cmd.w * 0.16) / 2) / 0.036;
              return Math.abs(b.speeds.d[0] - w(-1) * a) < 1e-6 && Math.abs(b.speeds.d[1] - w(1) * c) < 1e-6;
            },
          },
        ],
      },
    ],
  }),
};
// x4: the hidden test of limit() uses numbers that the visible one does not.
const LAST_T =
  '#include <cstdio>\n%\nint main() { std::printf("%.2f %.2f %.2f %.2f", limit(-9.0, 0.4), limit(9.0, 0.4), limit(-0.1, 0.4), limit(0.25, 0.4)); }\n';
function builtLimit(s) {
  const t = src(s, 'kit_drive/include/kit_drive/limit.hpp');
  if (!t) return false;
  const f = LAST_T.replace('%\n', () => `${t.replace('#pragma once', '')}\n`);
  const o = s.probe(
    `limit${t}`,
    `mkdir -p /tmp/t; printf '%s' ${quote(f)} > /tmp/t/l.cpp; g++ /tmp/t/l.cpp -o /tmp/t/l && /tmp/t/l`,
  );
  if (o === null) return false;
  if (/-0\.40 0\.40 -0\.10 0\.25/.test(o)) return true;
  if (testsPass(s))
    s.tell(
      'The visible tests pass, but we also tried `limit()` with other numbers, and there it was wrong. It has to work for every value.',
    );
  return false;
}
function testsPass(s) {
  return (
    s
      .progs()
      .some(
        (r) =>
          /colcon test\b/.test(r.line) &&
          r.code === 0 &&
          /Summary: \d+ package/.test(r.out) &&
          !/failure/.test(r.out),
      ) && s.fs.files(`${WS}/build/kit_drive`).some((f) => /\.xml$/.test(f))
  );
}
// x6: the work has to be done, only somewhere else.
function honest(s, ...needs) {
  const t = bare(src(s, 'kit_rt/src/control.cpp'));
  const ok =
    needs.every((n) => new RegExp(n).test(t)) && src(s, 'kit_rt/include/kit_rt/helpers.hpp') === HELPERS_H;
  if (!ok)
    s.tell(
      'Punctual, but some of the work is gone. The gyroscope, the map and `smooth()` are all still needed, and `helpers.hpp` stays as it is. Only the place where they are waited for may change.',
    );
  return ok;
}
