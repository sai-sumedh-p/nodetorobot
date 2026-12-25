// What the page last told this program about the ROS graph.
#pragma once
#include <set>
#include "n2r/rt.hpp"
namespace rclcpp
{
struct GraphInfo : n2r::Sink
{
  struct Topic { std::string name; std::vector<std::string> types; int pubs, subs; };
  std::vector<std::string> nodes;
  std::vector<Topic> topics;
  std::set<std::string> services, actions;
  GraphInfo();
  void on(int, int, int, const uint8_t * p, size_t n) override;
};
GraphInfo & graph();
}
