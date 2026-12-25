#pragma once
#include "tf2_msgs/msg/tf_message.hpp"
#include "tf2_ros/buffer.hpp"
namespace tf2_ros
{
// Fills a buffer from /tf and /tf_static, in a thread of its own.
class TransformListener
{
public:
  explicit TransformListener(Buffer & buffer, bool spin_thread = true);
  template<class N> TransformListener(Buffer & buffer, N &&, bool spin_thread = true) : TransformListener(buffer, spin_thread) {}
  ~TransformListener();

private:
  struct Impl;
  std::unique_ptr<Impl> i_;
};
}
