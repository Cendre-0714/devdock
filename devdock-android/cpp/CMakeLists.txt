cmake_minimum_required(VERSION 3.22)
project(devdock_llama)
# llama.cpp 源码放 devdock-android/cpp/llama.cpp（git clone https://github.com/ggml-org/llama.cpp）
# 需支持 qwen35 架构的较新版本，否则 Ornith GGUF 加载会报 unknown architecture。
set(LLAMA_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
set(LLAMA_BUILD_SERVER OFF CACHE BOOL "" FORCE)
add_subdirectory(llama.cpp)
add_library(devdock_llama SHARED devdock_llama.cpp)
target_link_libraries(devdock_llama llama ggml log)
