#pragma once
#include <stdexcept>
#include <string>
namespace ament_index_cpp
{
struct PackageNotFoundError : std::out_of_range { explicit PackageNotFoundError(const std::string & n) : std::out_of_range("package '" + n + "' not found") {} };
std::string get_package_share_directory(const std::string & package);
std::string get_package_prefix(const std::string & package);
}
