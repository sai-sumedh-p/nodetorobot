#include <deque>
#include <set>

#include "tf2_ros/buffer.hpp"
#include "tf2_ros/transform_listener.hpp"

namespace tf2_ros
{
struct Buffer::Impl
{
  struct Entry { int64_t t; std::string parent; tf2::Transform x; };
  struct Frame { bool fixed = false; std::deque<Entry> list; };
  std::map<std::string, Frame> frames;
  std::set<std::string> known;
  rclcpp::Clock::SharedPtr clock;
  int64_t cache;
  std::vector<std::string> chain(std::string f) const { std::vector<std::string> v{f}; while (v.size() < 200) { auto it = frames.find(f); if (it == frames.end() || it->second.list.empty()) break; f = it->second.list.back().parent; v.push_back(f); } return v; }
  static std::string sec(int64_t t) { char b[40]; snprintf(b, sizeof b, "%.6f", static_cast<double>(t) * 1e-9); return b; }
  tf2::Transform at(const std::string & f, int64_t t, const std::string & source, const std::string & target) const
  {
    auto & fr = frames.at(f);
    auto & l = fr.list;
    if (fr.fixed || t == 0) return l.back().x;
    std::string when = ", when looking up transform from frame [" + source + "] to frame [" + target + "]";
    if (t > l.back().t) throw tf2::ExtrapolationException("Lookup would require extrapolation into the future.  Requested time " + sec(t) + " but the latest data is at time " + sec(l.back().t) + when);
    if (t < l.front().t) throw tf2::ExtrapolationException("Lookup would require extrapolation into the past.  Requested time " + sec(t) + " but the earliest data is at time " + sec(l.front().t) + when);
    for (size_t i = 1; i < l.size(); i++) if (l[i].t >= t) { auto & a = l[i - 1]; auto & b = l[i]; double k = b.t == a.t ? 1 : static_cast<double>(t - a.t) / static_cast<double>(b.t - a.t); return tf2::Transform(a.x.getRotation().slerp(b.x.getRotation(), k), a.x.getOrigin().lerp(b.x.getOrigin(), k)); }
    return l.back().x;
  }
};
Buffer::Buffer(rclcpp::Clock::SharedPtr c, tf2::Duration cache) : i_(new Impl) { i_->clock = std::move(c); i_->cache = cache.count(); }
Buffer::~Buffer() = default;
void Buffer::clear() { i_->frames.clear(); i_->known.clear(); }
bool Buffer::setTransform(const geometry_msgs::msg::TransformStamped & m, const std::string &, bool fixed)
{
  auto strip = [](const std::string & s) { return !s.empty() && s[0] == '/' ? s.substr(1) : s; };
  auto child = strip(m.child_frame_id), parent = strip(m.header.frame_id);
  if (child.empty() || parent.empty() || child == parent) return false;
  auto & q = m.transform.rotation;
  double n = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
  if (std::fabs(n - 1) > 1e-2) { RCLCPP_ERROR(rclcpp::get_logger("tf2_buffer"), "TF_DENORMALIZED_QUATERNION: Ignoring transform for child_frame_id \"%s\" because of an invalid quaternion in the transform (%f %f %f %f)", child.c_str(), q.x, q.y, q.z, q.w); return false; }
  i_->known.insert(child); i_->known.insert(parent);
  auto & f = i_->frames[child];
  f.fixed = fixed;
  Impl::Entry e{static_cast<int64_t>(m.header.stamp.sec) * 1000000000 + m.header.stamp.nanosec, parent, tf2::Transform(tf2::Quaternion(q.x, q.y, q.z, q.w).normalized(), tf2::Vector3(m.transform.translation.x, m.transform.translation.y, m.transform.translation.z))};
  if (!f.list.empty() && f.list.back().t > e.t) { if (f.list.back().t - e.t > i_->cache) f.list.clear(); else return false; }
  f.list.push_back(e);
  while (f.list.size() > 1 && f.list.back().t - f.list.front().t > i_->cache) f.list.pop_front();
  return true;
}
geometry_msgs::msg::TransformStamped Buffer::lookupTransform(const std::string & target, const std::string & source, const tf2::TimePoint & time) const
{
  for (auto [f, what] : {std::pair{&target, "target_frame"}, std::pair{&source, "source_frame"}}) {
    if (f->empty()) throw tf2::InvalidArgumentException("Invalid argument passed to lookupTransform argument " + std::string(what) + " in tf2 frame_ids cannot be empty");
    if ((*f)[0] == '/') throw tf2::InvalidArgumentException("Invalid argument \"" + *f + "\" passed to lookupTransform argument " + what + " in tf2 frame_ids cannot start with a '/' like: ");
    if (!i_->known.count(*f)) throw tf2::LookupException("\"" + *f + "\" passed to lookupTransform argument " + what + " does not exist. ");
  }
  auto a = i_->chain(target), b = i_->chain(source);
  if (a.back() != b.back()) throw tf2::ConnectivityException("Could not find a connection between '" + target + "' and '" + source + "' because they are not part of the same tree.Tf has two or more unconnected trees.");
  while (a.size() > 1 && b.size() > 1 && a[a.size() - 2] == b[b.size() - 2]) { a.pop_back(); b.pop_back(); }
  int64_t t = time.time_since_epoch().count(), stamp = t;
  if (t == 0) { stamp = INT64_MAX; for (auto * c : {&a, &b}) for (size_t k = 0; k + 1 < c->size(); k++) { auto & f = i_->frames.at((*c)[k]); if (!f.fixed) stamp = std::min(stamp, f.list.back().t); } if (stamp == INT64_MAX) stamp = 0; }
  auto up = [&](const std::vector<std::string> & c) { tf2::Transform x; for (size_t k = 0; k + 1 < c.size(); k++) x = i_->at(c[k], t == 0 ? (i_->frames.at(c[k]).fixed ? 0 : stamp) : t, source, target) * x; return x; };
  tf2::Transform x = up(a).inverse() * up(b);
  geometry_msgs::msg::TransformStamped m;
  m.header.frame_id = target; m.child_frame_id = source;
  m.header.stamp.sec = static_cast<int32_t>(stamp / 1000000000); m.header.stamp.nanosec = static_cast<uint32_t>(stamp % 1000000000);
  auto q = x.getRotation(); auto v = x.getOrigin();
  m.transform.rotation.x = q.x(); m.transform.rotation.y = q.y(); m.transform.rotation.z = q.z(); m.transform.rotation.w = q.w();
  m.transform.translation.x = v.x(); m.transform.translation.y = v.y(); m.transform.translation.z = v.z();
  return m;
}
bool Buffer::canTransform(const std::string & a, const std::string & b, const tf2::TimePoint & t, std::string * e) const { try { lookupTransform(a, b, t); return true; } catch (const tf2::TransformException & x) { if (e) *e = x.what(); return false; } }
bool Buffer::canTransform(const std::string & a, const std::string & b, const tf2::TimePoint & t, tf2::Duration timeout, std::string * e) const { int64_t end = n2r::now_ns() + timeout.count(); for (;;) { if (canTransform(a, b, t, e)) return true; if (n2r::now_ns() >= end || !n2r::running()) return false; n2r::sleep_ms(10); } }
geometry_msgs::msg::TransformStamped Buffer::lookupTransform(const std::string & a, const std::string & b, const tf2::TimePoint & t, tf2::Duration timeout) const { canTransform(a, b, t, timeout); return lookupTransform(a, b, t); }
std::string Buffer::allFramesAsString() const { std::string s; for (auto & [k, f] : i_->frames) s += "Frame " + k + " exists with parent " + f.list.back().parent + ".\n"; return s; }

struct TransformListener::Impl { rclcpp::Node::SharedPtr node; rclcpp::Subscription<tf2_msgs::msg::TFMessage>::SharedPtr a, b; rclcpp::executors::SingleThreadedExecutor ex; std::thread th; };
TransformListener::TransformListener(Buffer & buf, bool) : i_(new Impl)
{
  static int count = 0;
  char name[60];
  snprintf(name, sizeof name, "transform_listener_impl_%x", 0x5a3f0 + 977 * ++count);
  i_->node = std::make_shared<rclcpp::Node>(name);
  rclcpp::QoS fixed(100);
  fixed.transient_local();
  i_->a = i_->node->create_subscription<tf2_msgs::msg::TFMessage>("/tf", 100, [&buf](const tf2_msgs::msg::TFMessage & m) { for (auto & t : m.transforms) buf.setTransform(t, "tf"); });
  i_->b = i_->node->create_subscription<tf2_msgs::msg::TFMessage>("/tf_static", fixed, [&buf](const tf2_msgs::msg::TFMessage & m) { for (auto & t : m.transforms) buf.setTransform(t, "tf", true); });
  i_->ex.add_node(i_->node);
  i_->th = std::thread([this] { i_->ex.spin(); });
}
TransformListener::~TransformListener() { i_->ex.cancel(); i_->th.join(); }
}  // namespace tf2_ros
