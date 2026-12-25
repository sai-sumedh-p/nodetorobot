#include "rclcpp_lifecycle/lifecycle_node.hpp"
namespace rclcpp_lifecycle
{
struct LifecycleNode::Hook : rclcpp::Entity
{
  LifecycleNode & n;
  rclcpp::Queue work;
  explicit Hook(LifecycleNode & n) : Entity(nullptr, 2), n(n) {}
  bool ready() override { return !work.empty(); }
  std::function<void()> take() override { return work.pop(); }
  void on(int, int rid, int, const uint8_t * p, size_t size) override
  {
    std::string what(reinterpret_cast<const char *>(p), size);
    work.push([this, rid, what] {
      auto was = n.state_;
      auto run = [&]() -> CallbackReturn {
        try {
          if (what == "configure") return n.on_configure(was);
          if (what == "activate") return n.on_activate(was);
          if (what == "deactivate") return n.on_deactivate(was);
          if (what == "cleanup") return n.on_cleanup(was);
          return n.on_shutdown(was);
        } catch (const std::exception & e) { RCLCPP_ERROR(n.get_logger(), "Caught exception in callback for transition: %s", e.what()); return CallbackReturn::ERROR; }
      };
      bool ok = run() == CallbackReturn::SUCCESS;
      if (ok) n.state_ = what == "configure" || what == "deactivate" ? State(2, "inactive") : what == "activate" ? State(3, "active") : what == "cleanup" ? State(1, "unconfigured") : State(4, "finalized");
      n2r::Json()("op", "lc_res")("rid", rid)("ok", ok).send();
    });
  }
};
LifecycleNode::LifecycleNode(const std::string & name, const std::string & ns, const rclcpp::NodeOptions & o) : Node(name, ns, o), hook_(std::make_shared<Hook>(*this)) { attach(hook_); n2r::Json()("op", "lifecycle")("n", id())("e", hook_->id).send(); }
LifecycleNode::~LifecycleNode() = default;
}  // namespace rclcpp_lifecycle
