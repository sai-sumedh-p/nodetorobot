#include <chrono>
#include <memory>
#include <string>

#include "rclcpp/rclcpp.hpp"
#include "scooter_interfaces/srv/estimate_range.hpp"

using namespace std::chrono_literals;
using scooter_interfaces::srv::EstimateRange;

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  auto node = rclcpp::Node::make_shared("ask_range");
  auto client = node->create_client<EstimateRange>("/scooter/estimate_range");
  while (!client->wait_for_service(1s)) {
    RCLCPP_INFO(node->get_logger(), "Waiting for the server");
  }
  auto request = std::make_shared<EstimateRange::Request>();
  request->charge = std::stod(argv[1]);
  request->load_kg = std::stod(argv[2]);
  auto future = client->async_send_request(request);
  if (rclcpp::spin_until_future_complete(node, future) == rclcpp::FutureReturnCode::SUCCESS) {
    auto answer = future.get();
    RCLCPP_INFO(node->get_logger(), "%.1f km, enough: %s", answer->range_km, answer->enough ? "yes" : "no");
  }
  rclcpp::shutdown();
  return 0;
}
