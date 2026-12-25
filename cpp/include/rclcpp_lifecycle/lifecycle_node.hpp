// Nodes that are configured, activated and paused from outside.
#pragma once
#include "lifecycle_msgs/msg/state.hpp"
#include "rclcpp/rclcpp.hpp"
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)

namespace rclcpp_lifecycle
{
class State { public: State(uint8_t id = 0, std::string label = "unknown") : id_(id), label_(std::move(label)) {} uint8_t id() const { return id_; } std::string label() const { return label_; } private: uint8_t id_; std::string label_; };
namespace node_interfaces { struct LifecycleNodeInterface { enum class CallbackReturn : uint8_t { SUCCESS = 97, FAILURE = 98, ERROR = 99 }; }; }

class LifecyclePublisherInterface { public: virtual ~LifecyclePublisherInterface() = default; virtual void on_activate() = 0; virtual void on_deactivate() = 0; virtual bool is_activated() const = 0; };
template<class T> class LifecyclePublisher : public rclcpp::Publisher<T>, public LifecyclePublisherInterface
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(LifecyclePublisher<T>)
  using rclcpp::Publisher<T>::Publisher;
  void publish(const T & m) override { if (check()) rclcpp::Publisher<T>::publish(m); }
  void publish(std::unique_ptr<T> m) override { if (check()) rclcpp::Publisher<T>::publish(std::move(m)); }
  void on_activate() override { on_ = true; }
  void on_deactivate() override { on_ = false; told_ = false; }
  bool is_activated() const override { return on_; }

private:
  bool check() { if (on_) return true; if (!told_) { told_ = true; RCLCPP_WARN(rclcpp::get_logger("LifecyclePublisher"), "Trying to publish message on the topic '%s', but the publisher is not activated", this->get_topic_name()); } return false; }
  bool on_ = false, told_ = false;
};
class LifecycleNode : public rclcpp::Node, public node_interfaces::LifecycleNodeInterface
{
public:
  RCLCPP_SMART_PTR_DEFINITIONS(LifecycleNode)
  using CallbackReturn = node_interfaces::LifecycleNodeInterface::CallbackReturn;
  explicit LifecycleNode(const std::string & name, const rclcpp::NodeOptions & o = rclcpp::NodeOptions()) : LifecycleNode(name, "", o) {}
  LifecycleNode(const std::string & name, const std::string & ns, const rclcpp::NodeOptions & o = rclcpp::NodeOptions());
  ~LifecycleNode() override;
  virtual CallbackReturn on_configure(const State &) { return CallbackReturn::SUCCESS; }
  virtual CallbackReturn on_cleanup(const State &) { return CallbackReturn::SUCCESS; }
  virtual CallbackReturn on_shutdown(const State &) { return CallbackReturn::SUCCESS; }
  virtual CallbackReturn on_activate(const State &) { for (auto & w : pubs_) if (auto p = w.lock()) p->on_activate(); return CallbackReturn::SUCCESS; }
  virtual CallbackReturn on_deactivate(const State &) { for (auto & w : pubs_) if (auto p = w.lock()) p->on_deactivate(); return CallbackReturn::SUCCESS; }
  virtual CallbackReturn on_error(const State &) { return CallbackReturn::FAILURE; }
  const State & get_current_state() const { return state_; }
  template<class T> std::shared_ptr<LifecyclePublisher<T>> create_publisher(const std::string & topic, const rclcpp::QoS & q) { auto p = std::make_shared<LifecyclePublisher<T>>(*this, topic, q); pubs_.push_back(p); return p; }

private:
  struct Hook;
  std::shared_ptr<Hook> hook_;
  std::vector<std::weak_ptr<LifecyclePublisherInterface>> pubs_;
  State state_{1, "unconfigured"};
};
}  // namespace rclcpp_lifecycle
#pragma clang attribute pop
