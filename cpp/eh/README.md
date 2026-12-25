Exception handling for C++ programs in the lab, taken from LLVM 22 (libcxxabi
and libunwind, Apache License 2.0 with LLVM Exceptions). The compiler package
comes without it. Our own parts: `include/`, `tag.S`, and `n2r_eh` in
`cxa_exception_storage.cpp`, which lets every thread of a program have its own
list of exceptions in flight.
