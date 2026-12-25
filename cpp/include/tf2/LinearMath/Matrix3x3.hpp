#pragma once
#include "tf2/LinearMath/Quaternion.hpp"
namespace tf2
{
class Matrix3x3
{
public:
  Matrix3x3() = default;
  explicit Matrix3x3(const Quaternion & q) { setRotation(q); }
  void setRotation(const Quaternion & q) { q_ = q.normalized(); }
  void getRotation(Quaternion & q) const { q = q_; }
  void setRPY(double r, double p, double y) { q_.setRPY(r, p, y); }
  void getRPY(double & roll, double & pitch, double & yaw) const
  {
    double x = q_.x(), y = q_.y(), z = q_.z(), w = q_.w(), s = 2 * (w * y - z * x);
    pitch = std::fabs(s) >= 1 ? std::copysign(M_PI / 2, s) : std::asin(s);
    roll = std::atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y));
    yaw = std::atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z));
  }
  Vector3 operator*(const Vector3 & v) const { return q_.rotate(v); }

private:
  Quaternion q_;
};
}
