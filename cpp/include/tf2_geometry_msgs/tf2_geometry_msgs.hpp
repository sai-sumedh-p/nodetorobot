// Turns geometry messages into tf2 types and back, and moves them to other frames.
#pragma once
#include "geometry_msgs/msg/point_stamped.hpp"
#include "geometry_msgs/msg/pose_stamped.hpp"
#include "geometry_msgs/msg/transform_stamped.hpp"
#include "geometry_msgs/msg/vector3_stamped.hpp"
#include "tf2/LinearMath/Transform.hpp"
#include "tf2_ros/buffer.hpp"
namespace tf2
{
inline void fromMsg(const geometry_msgs::msg::Quaternion & m, Quaternion & q) { q = Quaternion(m.x, m.y, m.z, m.w); }
inline void fromMsg(const geometry_msgs::msg::Point & m, Vector3 & v) { v = Vector3(m.x, m.y, m.z); }
inline void fromMsg(const geometry_msgs::msg::Vector3 & m, Vector3 & v) { v = Vector3(m.x, m.y, m.z); }
inline void fromMsg(const geometry_msgs::msg::Pose & m, Transform & t) { t = Transform(Quaternion(m.orientation.x, m.orientation.y, m.orientation.z, m.orientation.w), Vector3(m.position.x, m.position.y, m.position.z)); }
inline void fromMsg(const geometry_msgs::msg::Transform & m, Transform & t) { t = Transform(Quaternion(m.rotation.x, m.rotation.y, m.rotation.z, m.rotation.w), Vector3(m.translation.x, m.translation.y, m.translation.z)); }
inline geometry_msgs::msg::Quaternion toMsg(const Quaternion & q) { geometry_msgs::msg::Quaternion m; m.x = q.x(); m.y = q.y(); m.z = q.z(); m.w = q.w(); return m; }
inline geometry_msgs::msg::Transform toMsg(const Transform & t) { geometry_msgs::msg::Transform m; m.rotation = toMsg(t.getRotation()); m.translation.x = t.getOrigin().x(); m.translation.y = t.getOrigin().y(); m.translation.z = t.getOrigin().z(); return m; }
inline geometry_msgs::msg::Pose & toMsg(const Transform & t, geometry_msgs::msg::Pose & m) { m.orientation = toMsg(t.getRotation()); m.position.x = t.getOrigin().x(); m.position.y = t.getOrigin().y(); m.position.z = t.getOrigin().z(); return m; }
template<> inline void doTransform(const geometry_msgs::msg::PointStamped & in, geometry_msgs::msg::PointStamped & out, const geometry_msgs::msg::TransformStamped & s) { Transform t; fromMsg(s.transform, t); auto v = t * Vector3(in.point.x, in.point.y, in.point.z); out.point.x = v.x(); out.point.y = v.y(); out.point.z = v.z(); out.header = s.header; }
template<> inline void doTransform(const geometry_msgs::msg::Point & in, geometry_msgs::msg::Point & out, const geometry_msgs::msg::TransformStamped & s) { Transform t; fromMsg(s.transform, t); auto v = t * Vector3(in.x, in.y, in.z); out.x = v.x(); out.y = v.y(); out.z = v.z(); }
template<> inline void doTransform(const geometry_msgs::msg::PoseStamped & in, geometry_msgs::msg::PoseStamped & out, const geometry_msgs::msg::TransformStamped & s) { Transform t, p; fromMsg(s.transform, t); fromMsg(in.pose, p); toMsg(t * p, out.pose); out.header = s.header; }
template<> inline void doTransform(const geometry_msgs::msg::Pose & in, geometry_msgs::msg::Pose & out, const geometry_msgs::msg::TransformStamped & s) { Transform t, p; fromMsg(s.transform, t); fromMsg(in, p); toMsg(t * p, out); }
template<> inline void doTransform(const geometry_msgs::msg::Vector3Stamped & in, geometry_msgs::msg::Vector3Stamped & out, const geometry_msgs::msg::TransformStamped & s) { Quaternion q; fromMsg(s.transform.rotation, q); auto v = q.rotate(Vector3(in.vector.x, in.vector.y, in.vector.z)); out.vector.x = v.x(); out.vector.y = v.y(); out.vector.z = v.z(); out.header = s.header; }
}
