// The parts of GoogleTest that ROS 2 packages use.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <memory>
#include <sstream>
#include <string>
#include <vector>
#pragma clang attribute push(__attribute__((no_sanitize("address"))), apply_to = function)
namespace testing
{
class Test { public: virtual ~Test() = default; void Run() { SetUp(); TestBody(); TearDown(); } static void SetUpTestSuite() {} static void TearDownTestSuite() {} static void SetUpTestCase() {} static void TearDownTestCase() {} protected: virtual void SetUp() {} virtual void TearDown() {} private: virtual void TestBody() = 0; };
struct Case { std::string suite, name; std::function<Test *()> make; std::function<void()> begin, end; };
inline std::vector<Case> & cases() { static std::vector<Case> v; return v; }
inline bool & failed() { static bool f = false; return f; }
inline bool add(const char * s, const char * n, std::function<Test *()> f, std::function<void()> b, std::function<void()> e) { cases().push_back({s, n, std::move(f), std::move(b), std::move(e)}); return true; }
template<class T> std::string show(const T & v) { if constexpr (std::is_same_v<T, bool>) return v ? "true" : "false"; else if constexpr (std::is_convertible_v<T, std::string>) return "\"" + std::string(v) + "\""; else if constexpr (requires(std::ostream & o) { o << v; }) { std::ostringstream o; o << v; return o.str(); } else return "an object"; }
class Report
{
public:
  Report(bool bad, const char * file, int line, std::string text) : bad_(bad) { if (bad_) { failed() = true; printf("%s:%d: Failure\n%s", file, line, text.c_str()); } }
  template<class T> Report & operator<<(const T & v) { if (bad_) { std::ostringstream o; o << v; printf("%s", o.str().c_str()); more_ = true; } return *this; }
  ~Report() { if (bad_ && more_) printf("\n"); }

private:
  bool bad_, more_ = false;
};
struct Quit { void operator=(const Report &) const {} };
template<class A, class B, class Op> std::string compare(const char * a, const char * b, const A & x, const B & y, Op op, const char * how, bool equal = false)
{
  if (op(x, y)) return "";
  if (equal) return std::string("Expected equality of these values:\n  ") + a + (show(x) == a ? "" : "\n    Which is: " + show(x)) + "\n  " + b + (show(y) == b ? "" : "\n    Which is: " + show(y)) + "\n";
  return std::string("Expected: (") + a + ") " + how + " (" + b + "), actual: " + show(x) + " vs " + show(y) + "\n";
}
inline void InitGoogleTest(int *, char **) {}
inline int run_all()
{
  auto & all = cases();
  std::vector<std::string> suites;
  for (auto & c : all) if (std::find(suites.begin(), suites.end(), c.suite) == suites.end()) suites.push_back(c.suite);
  auto plural = [](size_t n, const char * w) { return std::to_string(n) + " " + w + (n == 1 ? "" : "s"); };
  printf("[==========] Running %s from %s.\n", plural(all.size(), "test").c_str(), plural(suites.size(), "test suite").c_str());
  std::vector<std::string> bad;
  size_t good = 0;
  for (auto & s : suites) {
    size_t n = 0;
    for (auto & c : all) n += c.suite == s;
    printf("[----------] %s from %s\n", plural(n, "test").c_str(), s.c_str());
    bool first = true;
    Case * last = nullptr;
    for (auto & c : all) {
      if (c.suite != s) continue;
      if (first) { c.begin(); first = false; }
      last = &c;
      printf("[ RUN      ] %s.%s\n", s.c_str(), c.name.c_str());
      failed() = false;
      try { std::unique_ptr<Test> t(c.make()); t->Run(); } catch (const std::exception & e) { failed() = true; printf("unknown file: Failure\nC++ exception with description \"%s\" thrown in the test body.\n", e.what()); }
      if (failed()) { bad.push_back(s + "." + c.name); printf("[  FAILED  ] %s.%s (0 ms)\n", s.c_str(), c.name.c_str()); } else { good++; printf("[       OK ] %s.%s (0 ms)\n", s.c_str(), c.name.c_str()); }
    }
    if (last) last->end();
    printf("[----------] %s from %s (0 ms total)\n\n", plural(n, "test").c_str(), s.c_str());
  }
  printf("[==========] %s from %s ran. (0 ms total)\n[  PASSED  ] %s.\n", plural(all.size(), "test").c_str(), plural(suites.size(), "test suite").c_str(), plural(good, "test").c_str());
  if (!bad.empty()) { printf("[  FAILED  ] %s, listed below:\n", plural(bad.size(), "test").c_str()); for (auto & b : bad) printf("[  FAILED  ] %s\n", b.c_str()); printf("\n %zu FAILED TEST%s\n", bad.size(), bad.size() == 1 ? "" : "S"); }
  return bad.empty() ? 0 : 1;
}
}  // namespace testing
#include <algorithm>
#include <memory>
#pragma clang attribute pop
#define RUN_ALL_TESTS() ::testing::run_all()
#define N2R_TEST(suite, name, base) \
  class suite##_##name##_Test : public base { private: void TestBody() override; static bool added_; }; \
  bool suite##_##name##_Test::added_ = ::testing::add(#suite, #name, [] { return static_cast<::testing::Test *>(new suite##_##name##_Test); }, [] { base::SetUpTestSuite(); base::SetUpTestCase(); }, [] { base::TearDownTestSuite(); base::TearDownTestCase(); }); \
  void suite##_##name##_Test::TestBody()
#define TEST(suite, name) N2R_TEST(suite, name, ::testing::Test)
#define TEST_F(suite, name) N2R_TEST(suite, name, suite)
#define N2R_CHECK(a, b, op, how, eq, end) if (auto n2r_t = ::testing::compare(#a, #b, a, b, [](const auto & x, const auto & y) { return x op y; }, how, eq); n2r_t.empty()) {} else end ::testing::Report(true, __FILE__, __LINE__, n2r_t)
#define N2R_BOOL(x, want, end) if (static_cast<bool>(x) == want) {} else end ::testing::Report(true, __FILE__, __LINE__, std::string("Value of: ") + #x + "\n  Actual: " + (want ? "false" : "true") + "\nExpected: " + (want ? "true" : "false") + "\n")
#define N2R_NEAR(a, b, e, end) if (std::fabs(static_cast<double>(a) - static_cast<double>(b)) <= (e)) {} else end ::testing::Report(true, __FILE__, __LINE__, std::string("The difference between ") + #a + " and " + #b + " is " + ::testing::show(std::fabs(static_cast<double>(a) - static_cast<double>(b))) + ", which exceeds " + #e + ", where\n" + #a + " evaluates to " + ::testing::show(a) + ",\n" + #b + " evaluates to " + ::testing::show(b) + ".\n")
#define N2R_THROW(s, type, end) if ([&] { try { s; } catch (const type &) { return true; } catch (...) { return false; } return false; }()) {} else end ::testing::Report(true, __FILE__, __LINE__, "Expected: " #s " throws an exception of type " #type ".\n  Actual: it does not.\n")
#define EXPECT_EQ(a, b) N2R_CHECK(a, b, ==, "==", true, )
#define EXPECT_NE(a, b) N2R_CHECK(a, b, !=, "!=", false, )
#define EXPECT_LT(a, b) N2R_CHECK(a, b, <, "<", false, )
#define EXPECT_LE(a, b) N2R_CHECK(a, b, <=, "<=", false, )
#define EXPECT_GT(a, b) N2R_CHECK(a, b, >, ">", false, )
#define EXPECT_GE(a, b) N2R_CHECK(a, b, >=, ">=", false, )
#define ASSERT_EQ(a, b) N2R_CHECK(a, b, ==, "==", true, return ::testing::Quit() =)
#define ASSERT_NE(a, b) N2R_CHECK(a, b, !=, "!=", false, return ::testing::Quit() =)
#define ASSERT_LT(a, b) N2R_CHECK(a, b, <, "<", false, return ::testing::Quit() =)
#define ASSERT_GT(a, b) N2R_CHECK(a, b, >, ">", false, return ::testing::Quit() =)
#define ASSERT_GE(a, b) N2R_CHECK(a, b, >=, ">=", false, return ::testing::Quit() =)
#define EXPECT_TRUE(x) N2R_BOOL(x, true, )
#define EXPECT_FALSE(x) N2R_BOOL(x, false, )
#define ASSERT_TRUE(x) N2R_BOOL(x, true, return ::testing::Quit() =)
#define ASSERT_FALSE(x) N2R_BOOL(x, false, return ::testing::Quit() =)
#define EXPECT_NEAR(a, b, e) N2R_NEAR(a, b, e, )
#define ASSERT_NEAR(a, b, e) N2R_NEAR(a, b, e, return ::testing::Quit() =)
#define EXPECT_DOUBLE_EQ(a, b) N2R_NEAR(a, b, 1e-12, )
#define EXPECT_FLOAT_EQ(a, b) N2R_NEAR(a, b, 1e-6, )
#define EXPECT_THROW(s, t) N2R_THROW(s, t, )
#define ASSERT_THROW(s, t) N2R_THROW(s, t, return ::testing::Quit() =)
#define EXPECT_NO_THROW(s) if ([&] { try { s; } catch (...) { return false; } return true; }()) {} else ::testing::Report(true, __FILE__, __LINE__, "Expected: " #s " doesn't throw an exception.\n  Actual: it throws.\n")
#define FAIL() return ::testing::Quit() = ::testing::Report(true, __FILE__, __LINE__, "Failed\n")
#define ADD_FAILURE() ::testing::Report(true, __FILE__, __LINE__, "Failed\n")
#define SUCCEED() (void) 0
