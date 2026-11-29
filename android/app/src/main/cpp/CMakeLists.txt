# Sound boarding (trial): ggwave decodes a passenger phone's boarding code from
# an ultrasonic chirp. Everything is built from the copy in ggwave/, offline.
cmake_minimum_required(VERSION 3.22.1)
project(soundboarding CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(soundboarding SHARED
    sound_boarding_jni.cpp
    ggwave/src/ggwave.cpp)
target_include_directories(soundboarding PRIVATE ggwave/include ggwave/src)
# ggwave is compiled into this one .so; only the JNI functions are exported.
target_compile_options(soundboarding PRIVATE -O2 -fvisibility=hidden -Wno-unused-parameter)
# 16 KB page alignment, required for new apps on Android 15+ devices.
target_link_options(soundboarding PRIVATE "-Wl,-z,max-page-size=16384")
