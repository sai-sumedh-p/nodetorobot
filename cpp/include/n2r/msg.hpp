// Reads and writes messages as CDR, the byte format that DDS uses. Generated
// message structs describe their fields in _io(); this file does the rest.
#pragma once
#include <array>
#include <cstdint>
#include <cstring>
#include <string>
#include <type_traits>
#include <vector>
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)

namespace n2r
{
template<class T> struct is_vector : std::false_type {};
template<class T, class A> struct is_vector<std::vector<T, A>> : std::true_type {};
template<class T> struct is_array : std::false_type {};
template<class T, size_t N> struct is_array<std::array<T, N>> : std::true_type {};

class Out
{
public:
  std::vector<uint8_t> bytes{0, 1, 0, 0};
  template<class T> void operator()(const T & v)
  {
    if constexpr (std::is_same_v<T, bool>) put<uint8_t>(v ? 1 : 0);
    else if constexpr (std::is_arithmetic_v<T>) put(v);
    else if constexpr (std::is_same_v<T, std::string>) { put(static_cast<uint32_t>(v.size() + 1)); add(v.c_str(), v.size() + 1); }
    else if constexpr (std::is_same_v<T, std::u16string>) { put(static_cast<uint32_t>(v.size())); add(v.data(), v.size() * 2); }
    else if constexpr (is_vector<T>::value) { put(static_cast<uint32_t>(v.size())); each(v); }
    else if constexpr (is_array<T>::value) each(v);
    else T::_io(*this, v);
  }

private:
  void add(const void * p, size_t n) { auto o = bytes.size(); bytes.resize(o + n); std::memcpy(bytes.data() + o, p, n); }
  void align(size_t n) { while ((bytes.size() - 4) % n) bytes.push_back(0); }
  template<class T> void put(T v) { align(sizeof(T)); add(&v, sizeof(T)); }
  template<class C> void each(const C & v)
  {
    using T = typename C::value_type;
    if constexpr (std::is_arithmetic_v<T> && !std::is_same_v<T, bool>) { if (!v.empty()) { align(sizeof(T)); add(v.data(), v.size() * sizeof(T)); } }
    else for (const auto & x : v) (*this)(static_cast<const T &>(x));
  }
};

class In
{
public:
  In(const uint8_t * p, size_t n) : p_(p), n_(n), at_(4) {}
  template<class T> void operator()(T & v)
  {
    if constexpr (std::is_same_v<T, bool>) v = get<uint8_t>() != 0;
    else if constexpr (std::is_arithmetic_v<T>) v = get<T>();
    else if constexpr (std::is_same_v<T, std::string>) { size_t n = get<uint32_t>(); v.assign(n && has(n) ? reinterpret_cast<const char *>(p_ + at_) : "", n && has(n) ? n - 1 : 0); at_ += n; }
    else if constexpr (std::is_same_v<T, std::u16string>) { size_t n = get<uint32_t>(); v.resize(has(n * 2) ? n : 0); std::memcpy(v.data(), p_ + at_, v.size() * 2); at_ += n * 2; }
    else if constexpr (is_vector<T>::value) { size_t n = get<uint32_t>(); if (n > n_) n = 0; v.resize(n); each(v); }
    else if constexpr (is_array<T>::value) each(v);
    else T::_io(*this, v);
  }

private:
  const uint8_t * p_;
  size_t n_, at_;
  bool has(size_t n) const { return at_ + n <= n_; }
  void align(size_t n) { while ((at_ - 4) % n) at_++; }
  template<class T> T get() { align(sizeof(T)); T v{}; if (has(sizeof(T))) std::memcpy(&v, p_ + at_, sizeof(T)); at_ += sizeof(T); return v; }
  template<class C> void each(C & v)
  {
    using T = typename C::value_type;
    if constexpr (std::is_same_v<T, bool>) for (size_t i = 0; i < v.size(); i++) v[i] = get<uint8_t>() != 0;
    else if constexpr (std::is_arithmetic_v<T>) { if (!v.empty()) { align(sizeof(T)); size_t n = v.size() * sizeof(T); if (has(n)) std::memcpy(v.data(), p_ + at_, n); at_ += n; } }
    else for (auto & x : v) (*this)(x);
  }
};
template<class T> std::vector<uint8_t> pack(const T & m) { Out o; o(m); return std::move(o.bytes); }
template<class T> void unpack(const uint8_t * p, size_t n, T & m) { In i(p, n); i(m); }
}  // namespace n2r
#pragma clang attribute pop
