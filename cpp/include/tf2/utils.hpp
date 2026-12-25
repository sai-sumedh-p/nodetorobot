#pragma once
#include "geometry_msgs/msg/quaternion.hpp"
#include "tf2/LinearMath/Matrix3x3.hpp"
namespace tf2
{
inline double getYaw(const Quaternion & q) { double r, p, y; Matrix3x3(q).getRPY(r, p, y); return y; }
inline double getYaw(const geometry_msgs::msg::Quaternion & q) { return getYaw(Quaternion(q.x, q.y, q.z, q.w)); }
}
