#pragma once
#include <chrono>
namespace tf2
{
using Duration = std::chrono::nanoseconds;
using TimePoint = std::chrono::time_point<std::chrono::system_clock, Duration>;
inline constexpr TimePoint TimePointZero = TimePoint(Duration::zero());
inline Duration durationFromSec(double s) { return Duration(static_cast<int64_t>(s * 1e9)); }
inline double durationToSec(const Duration & d) { return static_cast<double>(d.count()) * 1e-9; }
inline double timeToSec(const TimePoint & t) { return durationToSec(t.time_since_epoch()); }
}
