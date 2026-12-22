cmake_minimum_required(VERSION 3.16)
project(ParkSmart VERSION 2.0.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Vendored official Argon2id reference C library (zero external deps on Windows & Linux)
add_library(argon2_ref STATIC
    third_party/argon2/argon2.c
    third_party/argon2/core.c
    third_party/argon2/encoding.c
    third_party/argon2/ref.c
    third_party/argon2/thread.c
    third_party/argon2/blake2/blake2b.c
)
target_include_directories(argon2_ref PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/third_party/argon2)
if(NOT WIN32)
    target_compile_options(argon2_ref PRIVATE -pthread)
endif()

set(SPS_INCLUDES
    ${CMAKE_CURRENT_SOURCE_DIR}/third_party
    ${CMAKE_CURRENT_SOURCE_DIR}/third_party/argon2
    ${CMAKE_CURRENT_SOURCE_DIR}/backend
)

# Main REST API server executable
add_executable(smart_parking_server backend/main.cpp)
target_include_directories(smart_parking_server PRIVATE ${SPS_INCLUDES})
target_link_libraries(smart_parking_server PRIVATE argon2_ref)

if(WIN32)
    target_compile_definitions(smart_parking_server PRIVATE WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
    target_link_libraries(smart_parking_server PRIVATE ws2_32 bcrypt)
else()
    find_package(Threads REQUIRED)
    target_link_libraries(smart_parking_server PRIVATE Threads::Threads)
endif()

# Automated Unit & Integration Test executable
enable_testing()
add_executable(smart_parking_tests tests/test_main.cpp)
target_include_directories(smart_parking_tests PRIVATE ${SPS_INCLUDES})
target_link_libraries(smart_parking_tests PRIVATE argon2_ref)
if(WIN32)
    target_compile_definitions(smart_parking_tests PRIVATE WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
    target_link_libraries(smart_parking_tests PRIVATE bcrypt)
else()
    target_link_libraries(smart_parking_tests PRIVATE Threads::Threads)
endif()
add_test(NAME ParkSmartAllTests COMMAND smart_parking_tests)
