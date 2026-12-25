// Marks a class as a component. In this lab a component is built into a
// program of its own, as rclcpp_components_register_node(... EXECUTABLE ...) does.
#pragma once
#include "rclcpp/rclcpp.hpp"
#define RCLCPP_COMPONENTS_REGISTER_NODE(Class) \
  __attribute__((weak)) int main(int argc, char ** argv) { rclcpp::init(argc, argv); rclcpp::spin(std::make_shared<Class>(rclcpp::NodeOptions())); rclcpp::shutdown(); return 0; }
