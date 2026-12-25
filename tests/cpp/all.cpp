// One program that uses most of rclcpp the way ordinary packages do. The test
// next door drives it from the command line and compares what it prints.
#include <chrono>
#include <functional>
#include <memory>
#include <string>
#include <thread>
#include <vector>

#include "example_interfaces/action/fibonacci.hpp"
#include "example_interfaces/srv/add_two_ints.hpp"
#include "geometry_msgs/msg/point_stamped.hpp"
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "rclcpp/rclcpp.hpp"
#include "rclcpp_action/rclcpp_action.hpp"
#include "sensor_msgs/msg/laser_scan.hpp"
#include "std_msgs/msg/int32.hpp"
#include "std_msgs/msg/string.hpp"
#include "tf2/LinearMath/Quaternion.hpp"
#include "tf2_geometry_msgs/tf2_geometry_msgs.hpp"
#include "tf2_ros/buffer.hpp"
#include "tf2_ros/static_transform_broadcaster.hpp"
#include "tf2_ros/transform_broadcaster.hpp"
#include "tf2_ros/transform_listener.hpp"

using namespace std::chrono_literals;
using std::placeholders::_1;
using std::placeholders::_2;
using AddTwoInts = example_interfaces::srv::AddTwoInts;
using Fibonacci = example_interfaces::action::Fibonacci;

class Worker : public rclcpp::Node
{
public:
  using GoalHandle = rclcpp_action::ServerGoalHandle<Fibonacci>;
  explicit Worker(const rclcpp::NodeOptions & options = rclcpp::NodeOptions()) : Node("worker", options)
  {
    rcl_interfaces::msg::ParameterDescriptor d;
    d.description = "How fast to go";
    rcl_interfaces::msg::FloatingPointRange r;
    r.from_value = 0.0;
    r.to_value = 2.0;
    d.floating_point_range.push_back(r);
    speed_ = declare_parameter<double>("speed", 0.5, d);
    names_ = declare_parameter("names", std::vector<std::string>{"left", "right"});
    on_set_ = add_on_set_parameters_callback([this](const std::vector<rclcpp::Parameter> & ps) {
      rcl_interfaces::msg::SetParametersResult out;
      out.successful = true;
      for (const auto & p : ps) {
        if (p.get_name() == "speed" && p.as_double() == 1.5) { out.successful = false; out.reason = "not this speed"; } else if (p.get_name() == "speed") speed_ = p.as_double();
      }
      return out;
    });
    service_ = create_service<AddTwoInts>("add", std::bind(&Worker::add, this, _1, _2));
    server_ = rclcpp_action::create_server<Fibonacci>(this, "fib",
      [this](const rclcpp_action::GoalUUID &, std::shared_ptr<const Fibonacci::Goal> goal) { RCLCPP_INFO(get_logger(), "goal %d", goal->order); return goal->order > 20 ? rclcpp_action::GoalResponse::REJECT : rclcpp_action::GoalResponse::ACCEPT_AND_EXECUTE; },
      [](const std::shared_ptr<GoalHandle>) { return rclcpp_action::CancelResponse::ACCEPT; },
      [this](const std::shared_ptr<GoalHandle> h) { std::thread{std::bind(&Worker::execute, this, _1), h}.detach(); });
    rclcpp::QoS latched(1);
    latched.transient_local().reliable();
    info_ = create_publisher<std_msgs::msg::String>("info", latched);
    std_msgs::msg::String m;
    m.data = names_.at(0) + "+" + names_.at(1);
    info_->publish(m);
    scan_ = create_subscription<sensor_msgs::msg::LaserScan>("scan", rclcpp::SensorDataQoS(), [this](sensor_msgs::msg::LaserScan::ConstSharedPtr s) { RCLCPP_INFO(get_logger(), "scan %zu %.1f %s", s->ranges.size(), s->ranges.empty() ? -1.0F : s->ranges[1], s->header.frame_id.c_str()); });
  }

private:
  void add(const std::shared_ptr<AddTwoInts::Request> q, std::shared_ptr<AddTwoInts::Response> r) { r->sum = q->a + q->b; RCLCPP_INFO_STREAM(get_logger(), "add " << q->a << " " << q->b << " at speed " << speed_); }
  void execute(const std::shared_ptr<GoalHandle> h)
  {
    rclcpp::Rate rate(10.0);
    auto feedback = std::make_shared<Fibonacci::Feedback>();
    auto & seq = feedback->sequence;
    seq = {0, 1};
    auto result = std::make_shared<Fibonacci::Result>();
    for (int i = 1; i < h->get_goal()->order && rclcpp::ok(); ++i) {
      if (h->is_canceling()) { result->sequence = seq; h->canceled(result); RCLCPP_INFO(get_logger(), "canceled"); return; }
      seq.push_back(seq[static_cast<size_t>(i)] + seq[static_cast<size_t>(i - 1)]);
      h->publish_feedback(feedback);
      rate.sleep();
    }
    result->sequence = seq;
    h->succeed(result);
  }
  double speed_ = 0;
  std::vector<std::string> names_;
  OnSetParametersCallbackHandle::SharedPtr on_set_;
  rclcpp::Service<AddTwoInts>::SharedPtr service_;
  rclcpp_action::Server<Fibonacci>::SharedPtr server_;
  rclcpp::Publisher<std_msgs::msg::String>::SharedPtr info_;
  rclcpp::Subscription<sensor_msgs::msg::LaserScan>::SharedPtr scan_;
};

static void clients()
{
  auto node = rclcpp::Node::make_shared("asker");
  auto client = node->create_client<AddTwoInts>("add");
  while (!client->wait_for_service(1s)) RCLCPP_INFO(node->get_logger(), "waiting");
  auto q = std::make_shared<AddTwoInts::Request>();
  q->a = 40;
  q->b = 2;
  auto answer = client->async_send_request(q);
  if (rclcpp::spin_until_future_complete(node, answer) == rclcpp::FutureReturnCode::SUCCESS) RCLCPP_INFO(node->get_logger(), "sum %ld", static_cast<long>(answer.get()->sum));
  auto action = rclcpp_action::create_client<Fibonacci>(node, "fib");
  if (!action->wait_for_action_server(5s)) return;
  Fibonacci::Goal goal;
  goal.order = 6;
  auto options = rclcpp_action::Client<Fibonacci>::SendGoalOptions();
  int steps = 0;
  options.feedback_callback = [&steps](rclcpp_action::ClientGoalHandle<Fibonacci>::SharedPtr, const std::shared_ptr<const Fibonacci::Feedback>) { steps++; };
  auto sent = action->async_send_goal(goal, options);
  rclcpp::spin_until_future_complete(node, sent);
  auto handle = sent.get();
  auto done = action->async_get_result(handle);
  rclcpp::spin_until_future_complete(node, done);
  auto wrapped = done.get();
  RCLCPP_INFO(node->get_logger(), "result %d last %d after %d steps", static_cast<int>(wrapped.code), wrapped.result->sequence.back(), steps);
  goal.order = 15;
  sent = action->async_send_goal(goal);
  rclcpp::spin_until_future_complete(node, sent);
  handle = sent.get();
  auto cancel = action->async_cancel_goal(handle);
  rclcpp::spin_until_future_complete(node, cancel);
  done = action->async_get_result(handle);
  rclcpp::spin_until_future_complete(node, done);
  RCLCPP_INFO(node->get_logger(), "second %s", done.get().code == rclcpp_action::ResultCode::CANCELED ? "canceled" : "not canceled");
  goal.order = 99;
  sent = action->async_send_goal(goal);
  rclcpp::spin_until_future_complete(node, sent);
  RCLCPP_INFO(node->get_logger(), "third %s", sent.get() ? "accepted" : "rejected");
}

static void frames()
{
  auto node = std::make_shared<rclcpp::Node>("frames");
  tf2_ros::StaticTransformBroadcaster fixed(node);
  tf2_ros::TransformBroadcaster moving(node);
  auto buffer = std::make_unique<tf2_ros::Buffer>(node->get_clock());
  tf2_ros::TransformListener listener(*buffer);
  geometry_msgs::msg::TransformStamped t;
  t.header.stamp = node->now();
  t.header.frame_id = "base_link";
  t.child_frame_id = "laser";
  t.transform.translation.x = 0.1;
  tf2::Quaternion turn;
  turn.setRPY(0, 0, M_PI / 2);
  t.transform.rotation = tf2::toMsg(turn);
  fixed.sendTransform(t);
  t.header.frame_id = "map";
  t.child_frame_id = "base_link";
  t.transform.translation.x = 2.0;
  t.transform.rotation = tf2::toMsg(tf2::Quaternion::getIdentity());
  moving.sendTransform(t);
  auto x = buffer->lookupTransform("map", "laser", tf2::TimePointZero, 1s);
  try { buffer->lookupTransform("map", "moon", tf2::TimePointZero); } catch (const tf2::TransformException & e) { RCLCPP_WARN(node->get_logger(), "%s", e.what()); }
  geometry_msgs::msg::PointStamped p;
  p.header.frame_id = "laser";
  p.point.x = 1.0;
  auto m = buffer->transform(p, "map", 100ms);
  RCLCPP_INFO(node->get_logger(), "laser at %.2f, point at %.2f %.2f in %s", x.transform.translation.x, m.point.x, m.point.y, m.header.frame_id.c_str());
}

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  std::string what = argc > 1 ? argv[1] : "worker";
  if (what == "clients") clients();
  else if (what == "frames") frames();
  else { rclcpp::executors::MultiThreadedExecutor ex; auto w = std::make_shared<Worker>(); ex.add_node(w); ex.spin(); RCLCPP_INFO(rclcpp::get_logger("main"), "bye"); }
  rclcpp::shutdown();
  return 0;
}
