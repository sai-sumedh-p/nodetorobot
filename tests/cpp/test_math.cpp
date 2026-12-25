#include <gtest/gtest.h>
#include <string>
static int twice(int x) { return x * 2; }
TEST(Math, Twice) { EXPECT_EQ(twice(4), 8); }
TEST(Math, Wrong) { EXPECT_EQ(twice(4), 9) << "on purpose"; EXPECT_NEAR(0.1 + 0.2, 0.3, 1e-9); }
class Fix : public ::testing::Test { protected: void SetUp() override { s = "ready"; } std::string s; };
TEST_F(Fix, SetUp) { ASSERT_TRUE(s == "ready"); EXPECT_LT(1, 2); EXPECT_THROW(throw std::string("x"), std::string); }
