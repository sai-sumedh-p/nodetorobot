#include <algorithm>
#include <memory>

#include "rclcpp/rclcpp.hpp"
#include "scooter_interfaces/srv/estimate_range.hpp"

using scooter_interfaces::srv::EstimateRange;

class RangeServer : public rclcpp::Node
{
public:
  RangeServer() : Node("range_server")
  {
    service_ = create_service<EstimateRange>(
      "/scooter/estimate_range",
      [this](
        const EstimateRange::Request::SharedPtr request,
        EstimateRange::Response::SharedPtr response) {
        response->range_km = std::max(0.0, request->charge * (40.0 - request->load_kg / 5.0));
        response->enough = response->range_km >= 10.0;
        RCLCPP_INFO(get_logger(), "%.1f km", response->range_km);
      });
  }

private:
  rclcpp::Service<EstimateRange>::SharedPtr service_;
};

int main(int argc, char ** argv)
{
  rclcpp::init(argc, argv);
  rclcpp::spin(std::make_shared<RangeServer>());
  rclcpp::shutdown();
  return 0;
}
