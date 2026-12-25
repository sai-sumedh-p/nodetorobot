#pragma once
#include "tf2/LinearMath/Vector3.hpp"
namespace tf2
{
class Quaternion
{
public:
  Quaternion() = default;
  Quaternion(double x, double y, double z, double w) : x_(x), y_(y), z_(z), w_(w) {}
  Quaternion(const Vector3 & axis, double angle) { setRotation(axis, angle); }
  static Quaternion getIdentity() { return {0, 0, 0, 1}; }
  void setRPY(double r, double p, double y)
  {
    double cr = std::cos(r / 2), sr = std::sin(r / 2), cp = std::cos(p / 2), sp = std::sin(p / 2), cy = std::cos(y / 2), sy = std::sin(y / 2);
    *this = {sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy};
  }
  void setRotation(const Vector3 & a, double angle) { double l = a.length(); double s = l > 0 ? std::sin(angle / 2) / l : 0; *this = {a.x() * s, a.y() * s, a.z() * s, std::cos(angle / 2)}; }
  double x() const { return x_; }
  double y() const { return y_; }
  double z() const { return z_; }
  double w() const { return w_; }
  double getX() const { return x_; }
  double getY() const { return y_; }
  double getZ() const { return z_; }
  double getW() const { return w_; }
  double dot(const Quaternion & o) const { return x_ * o.x_ + y_ * o.y_ + z_ * o.z_ + w_ * o.w_; }
  double length() const { return std::sqrt(dot(*this)); }
  Quaternion & normalize() { double l = length(); if (l > 0) *this = {x_ / l, y_ / l, z_ / l, w_ / l}; return *this; }
  Quaternion normalized() const { auto q = *this; return q.normalize(); }
  Quaternion inverse() const { return {-x_, -y_, -z_, w_}; }
  Quaternion operator*(const Quaternion & o) const { return {w_ * o.x_ + x_ * o.w_ + y_ * o.z_ - z_ * o.y_, w_ * o.y_ - x_ * o.z_ + y_ * o.w_ + z_ * o.x_, w_ * o.z_ + x_ * o.y_ - y_ * o.x_ + z_ * o.w_, w_ * o.w_ - x_ * o.x_ - y_ * o.y_ - z_ * o.z_}; }
  Quaternion & operator*=(const Quaternion & o) { return *this = *this * o; }
  double getAngle() const { return 2 * std::acos(std::fmax(-1.0, std::fmin(1.0, w_))); }
  double angleShortestPath(const Quaternion & o) const { return 2 * std::acos(std::fmin(1.0, std::fabs(dot(o)))); }
  Vector3 rotate(const Vector3 & v) const { Vector3 u(x_, y_, z_); auto t = u.cross(v) * 2.0; return v + t * w_ + u.cross(t); }
  Quaternion slerp(const Quaternion & o, double t) const
  {
    double d = dot(o), s = d < 0 ? -1 : 1;
    d *= s;
    double a = 1 - t, b = t;
    if (d < 0.9995) { double th = std::acos(d), n = std::sin(th); a = std::sin((1 - t) * th) / n; b = std::sin(t * th) / n; }
    b *= s;
    return Quaternion(x_ * a + o.x_ * b, y_ * a + o.y_ * b, z_ * a + o.z_ * b, w_ * a + o.w_ * b).normalized();
  }

private:
  double x_ = 0, y_ = 0, z_ = 0, w_ = 1;
};
inline Vector3 quatRotate(const Quaternion & q, const Vector3 & v) { return q.rotate(v); }
}
