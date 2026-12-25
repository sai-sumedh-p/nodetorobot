#pragma once
#include <cmath>
namespace tf2
{
using tf2Scalar = double;
class Vector3
{
public:
  Vector3(double x = 0, double y = 0, double z = 0) : v_{x, y, z} {}
  double x() const { return v_[0]; }
  double y() const { return v_[1]; }
  double z() const { return v_[2]; }
  double getX() const { return v_[0]; }
  double getY() const { return v_[1]; }
  double getZ() const { return v_[2]; }
  void setX(double a) { v_[0] = a; }
  void setY(double a) { v_[1] = a; }
  void setZ(double a) { v_[2] = a; }
  void setValue(double x, double y, double z) { v_[0] = x; v_[1] = y; v_[2] = z; }
  double operator[](int i) const { return v_[i]; }
  Vector3 operator+(const Vector3 & o) const { return {x() + o.x(), y() + o.y(), z() + o.z()}; }
  Vector3 operator-(const Vector3 & o) const { return {x() - o.x(), y() - o.y(), z() - o.z()}; }
  Vector3 operator-() const { return {-x(), -y(), -z()}; }
  Vector3 operator*(double k) const { return {x() * k, y() * k, z() * k}; }
  double dot(const Vector3 & o) const { return x() * o.x() + y() * o.y() + z() * o.z(); }
  Vector3 cross(const Vector3 & o) const { return {y() * o.z() - z() * o.y(), z() * o.x() - x() * o.z(), x() * o.y() - y() * o.x()}; }
  double length2() const { return dot(*this); }
  double length() const { return std::sqrt(length2()); }
  double distance(const Vector3 & o) const { return (*this - o).length(); }
  Vector3 & normalize() { double l = length(); if (l > 0) *this = *this * (1 / l); return *this; }
  Vector3 lerp(const Vector3 & o, double t) const { return *this + (o - *this) * t; }

private:
  double v_[3];
};
}
