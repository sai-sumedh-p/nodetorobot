// The names for smart pointers that every class of rclcpp has.
#pragma once
#include <memory>
#include <utility>
#define RCLCPP_SHARED_PTR_DEFINITIONS(...) \
  using SharedPtr = std::shared_ptr<__VA_ARGS__>; \
  using ConstSharedPtr = std::shared_ptr<const __VA_ARGS__>; \
  using WeakPtr = std::weak_ptr<__VA_ARGS__>;
#define RCLCPP_SMART_PTR_DEFINITIONS(...) \
  RCLCPP_SHARED_PTR_DEFINITIONS(__VA_ARGS__) \
  using UniquePtr = std::unique_ptr<__VA_ARGS__>; \
  template<class ... Args> static std::shared_ptr<__VA_ARGS__> make_shared(Args && ... args) { return std::make_shared<__VA_ARGS__>(std::forward<Args>(args) ...); } \
  template<class ... Args> static std::unique_ptr<__VA_ARGS__> make_unique(Args && ... args) { return std::make_unique<__VA_ARGS__>(std::forward<Args>(args) ...); }
#define RCLCPP_DISABLE_COPY(...) \
  __VA_ARGS__(const __VA_ARGS__ &) = delete; \
  __VA_ARGS__ & operator=(const __VA_ARGS__ &) = delete;
