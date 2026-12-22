cmake_minimum_required(VERSION 3.16)
project(SmartParkingSystem VERSION 1.0.0 LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Common include directories
set(SPS_INCLUDES
    ${CMAKE_CURRENT_SOURCE_DIR}/third_party
    ${CMAKE_CURRENT_SOURCE_DIR}/backend
)

# Main REST API server executable
add_executable(smart_parking_server
    backend/main.cpp
)
target_include_directories(smart_parking_server PRIVATE ${SPS_INCLUDES})

if(WIN32)
    target_compile_definitions(smart_parking_server PRIVATE WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
    target_link_libraries(smart_parking_server PRIVATE ws2_32)
else()
    find_package(Threads REQUIRED)
    target_link_libraries(smart_parking_server PRIVATE Threads::Threads)
endif()

if(MSVC)
    target_compile_options(smart_parking_server PRIVATE /W4 /utf-8)
else()
    target_compile_options(smart_parking_server PRIVATE -Wall -Wextra -Wpedantic)
endif()

# Automated Unit & Integration Test executable
enable_testing()
add_executable(smart_parking_tests
    tests/test_main.cpp
)
target_include_directories(smart_parking_tests PRIVATE ${SPS_INCLUDES})
if(WIN32)
    target_compile_definitions(smart_parking_tests PRIVATE WIN32_LEAN_AND_MEAN _WIN32_WINNT=0x0A00)
endif()
add_test(NAME SmartParkingAllTests COMMAND smart_parking_tests)
