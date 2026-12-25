#pragma once
#include "tf2/LinearMath/Matrix3x3.hpp"
namespace tf2
{
class Transform
{
public:
  Transform() = default;
  explicit Transform(const Quaternion & q, const Vector3 & t = Vector3()) : q_(q), t_(t) {}
  const Vector3 & getOrigin() const { return t_; }
  Quaternion getRotation() const { return q_; }
  Matrix3x3 getBasis() const { return Matrix3x3(q_); }
  void setOrigin(const Vector3 & t) { t_ = t; }
  void setRotation(const Quaternion & q) { q_ = q; }
  void setIdentity() { *this = Transform(); }
  Vector3 operator*(const Vector3 & v) const { return q_.rotate(v) + t_; }
  Quaternion operator*(const Quaternion & q) const { return q_ * q; }
  Transform operator*(const Transform & o) const { return Transform(q_ * o.q_, *this * o.t_); }
  Transform inverse() const { auto q = q_.inverse(); return Transform(q, -q.rotate(t_)); }

private:
  Quaternion q_;
  Vector3 t_;
};
}
