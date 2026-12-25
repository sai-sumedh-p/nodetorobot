// Mistakes that crash programs, each behind a word on the command line.
#include <cstdio>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>
struct Lidar { int port = 3; std::vector<float> ranges = std::vector<float>(8, 1.0F); };
static int read_port(const Lidar * l) { return l->port; }
int main(int argc, char ** argv)
{
  std::string what = argc > 1 ? argv[1] : "";
  std::unique_ptr<Lidar> none;
  if (what == "null") printf("%d\n", read_port(none.get()));
  if (what == "range") { std::vector<int> v{1, 2, 3}; printf("%d\n", v[static_cast<size_t>(argc + 5)]); }
  if (what == "freed") { auto * l = new Lidar(); const float * r = l->ranges.data(); delete l; printf("%.1f\n", static_cast<double>(r[2])); }
  if (what == "beyond") { auto * b = new int[4]; b[argc + 2] = 7; printf("%d\n", b[argc + 2]); delete[] b; }
  if (what == "throw") throw std::invalid_argument("no such port");
  if (what == "at") { try { std::vector<int>{1}.at(4); } catch (const std::out_of_range & e) { printf("caught %s\n", e.what()); } }
  printf("end\n");
}
