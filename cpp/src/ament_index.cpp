#include "ament_index_cpp/get_package_share_directory.hpp"

#include <stdlib.h>
#include <unistd.h>
namespace ament_index_cpp
{
// The page puts the folders of all packages into this variable.
std::string get_package_prefix(const std::string & package)
{
  const char * all = getenv("N2R_PACKAGES");
  std::string s = all ? all : "", key = "\n" + package + "\t";
  auto a = ("\n" + s).find(key);
  if (a == std::string::npos) throw PackageNotFoundError(package);
  auto from = a + key.size() - 1, to = s.find('\n', from);
  return s.substr(from, to == std::string::npos ? to : to - from);
}
std::string get_package_share_directory(const std::string & package) { return get_package_prefix(package) + "/share/" + package; }
}
