// What a node keeps inside.
#pragma once
#include "rclcpp/rclcpp.hpp"

namespace rclcpp
{
std::string value_json(const ParameterValue & v);
ParameterValue read_value(const std::string & type, const std::string & text, const std::vector<std::string> & list);
// ---- nodes ----
struct ParamEntry { ParameterValue value; rcl_interfaces::msg::ParameterDescriptor desc; ParameterType want; };
struct Node::Impl : n2r::Sink
{
  std::string name, ns, full, plain;
  NodeOptions options;
  int id;
  Clock::SharedPtr clock = std::make_shared<Clock>(RCL_ROS_TIME);
  CallbackGroup::SharedPtr group = std::make_shared<CallbackGroup>(CallbackGroupType::MutuallyExclusive);
  std::vector<std::weak_ptr<Entity>> entities;
  std::map<std::string, ParamEntry> params;
  std::map<std::string, ParameterValue> overrides;
  std::vector<std::weak_ptr<OnSetParametersCallbackHandle>> hooks;
  std::shared_ptr<Entity> clock_sub;
  Queue work{1000};

  rcl_interfaces::msg::SetParametersResult set(const Parameter & p)
  {
    rcl_interfaces::msg::SetParametersResult r;
    r.successful = true;
    auto it = params.find(p.get_name());
    if (it == params.end()) { r.successful = false; r.reason = "parameter '" + p.get_name() + "' cannot be set because it was not declared"; if (!options.allow_undeclared_parameters()) return r; it = params.insert({p.get_name(), {ParameterValue(), {}, p.get_type()}}).first; r = {}; r.successful = true; }
    auto & e = it->second;
    if (e.desc.read_only) { r.successful = false; r.reason = "parameter '" + p.get_name() + "' cannot be set because it is read-only"; return r; }
    if (!e.desc.dynamic_typing && e.want != PARAMETER_NOT_SET && p.get_type() != e.want) { r.successful = false; r.reason = "Wrong parameter type, parameter {" + p.get_name() + "} is of type {" + to_string(e.want) + "}, setting it to {" + to_string(p.get_type()) + "} is not allowed."; return r; }
    if (p.get_type() == PARAMETER_DOUBLE) for (auto & g : e.desc.floating_point_range) { double v = p.as_double(); if (v < g.from_value || v > g.to_value) { r.successful = false; r.reason = "Parameter {" + p.get_name() + "} doesn't comply with floating point range."; return r; } }
    if (p.get_type() == PARAMETER_INTEGER) for (auto & g : e.desc.integer_range) { auto v = p.as_int(); if (v < g.from_value || v > g.to_value) { r.successful = false; r.reason = "Parameter {" + p.get_name() + "} doesn't comply with integer range."; return r; } }
    for (auto & w : hooks) if (auto h = w.lock()) { auto q = h->f({p}); if (!q.successful) return q; }
    e.value = p.get_parameter_value();
    if (p.get_name() == "use_sim_time") sim(e.value.get_type() == PARAMETER_BOOL && e.value.get<bool>());
    return r;
  }
  void tell(const char * op, const std::string & n, const ParamEntry & e)
  {
    n2r::Json d;
    d("description", e.desc.description)("read_only", e.desc.read_only);
    n2r::Json()("op", op)("n", id)("name", n).raw("value", value_json(e.value)).raw("desc", d.str()).send();
  }
  // ros2 param set
  void on(int, int rid, int, const uint8_t * p, size_t n) override
  {
    std::vector<std::string> f(1);
    for (size_t i = 0; i < n; i++) if (p[i] == '\t') f.emplace_back(); else f.back() += static_cast<char>(p[i]);
    f.resize(std::max<size_t>(f.size(), 3));
    work.push([this, rid, f] {
      auto r = set(Parameter(f[0], read_value(f[1], f[2], std::vector<std::string>(f.begin() + 3, f.end()))));
      n2r::Json()("op", "param_res")("rid", rid)("ok", r.successful)("reason", r.reason).send();
    });
  }
  void sim(bool on);
};
}  // namespace rclcpp
