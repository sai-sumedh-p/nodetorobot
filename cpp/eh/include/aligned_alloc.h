#pragma once
#include <stdlib.h>
namespace std { inline void* __libcpp_aligned_alloc(size_t a, size_t n) { return aligned_alloc(a, (n + a - 1) & ~(a - 1)); } inline void __libcpp_aligned_free(void* p) { free(p); } }
