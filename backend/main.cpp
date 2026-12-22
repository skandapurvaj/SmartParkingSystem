#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#endif

#include <csignal>
#include <filesystem>
#include <iostream>
#include <string>

#include "httplib.h"
#include "managers/ParkingManager.h"
#include "routes/ApiRoutes.h"

namespace {
httplib::Server* g_server = nullptr;

void handleSignal(int) {
    if (g_server != nullptr) {
        g_server->stop();
    }
}
} // namespace

int main(int argc, char* argv[]) {
    std::string host = "127.0.0.1";
    int port = 8080;
    std::string dataDir = "data";
    std::string frontendDir = "frontend";

    for (int i = 1; i < argc; ++i) {
        std::string arg = argv[i];
        if (arg == "--port" && i + 1 < argc) {
            port = std::stoi(argv[++i]);
        } else if (arg == "--host" && i + 1 < argc) {
            host = argv[++i];
        } else if (arg == "--data-dir" && i + 1 < argc) {
            dataDir = argv[++i];
        } else if (arg == "--frontend-dir" && i + 1 < argc) {
            frontendDir = argv[++i];
        }
    }

    // Resolve paths cleanly if launched from build/ directory
    if (!std::filesystem::exists(dataDir) && std::filesystem::exists("../" + dataDir)) {
        dataDir = "../" + dataDir;
    }
    if (!std::filesystem::exists(frontendDir) && std::filesystem::exists("../" + frontendDir)) {
        frontendDir = "../" + frontendDir;
    }

    std::cout << "========================================================\n";
    std::cout << "  Smart Parking Slot Allocation System (C++17 Backend)  \n";
    std::cout << "  Custom DS: HashTable | LinkedList | Queue | MinHeap   \n";
    std::cout << "========================================================\n";
    std::cout << "Data directory     : " << std::filesystem::absolute(dataDir).string() << "\n";
    std::cout << "Frontend directory : " << std::filesystem::absolute(frontendDir).string() << "\n";

    try {
        sps::ParkingManager manager(dataDir);

        // On very first run (no active vehicles yet), seed realistic demo data
        if (manager.activeVehicleCount() == 0 && !std::filesystem::exists(dataDir + "/history.json")) {
            std::cout << "Initializing fresh workspace with sample demonstration data...\n";
            manager.populateDemoScenario();
        } else if (manager.activeVehicleCount() == 0) {
            auto hist = manager.getHistory();
            if (hist.value("totalRecords", 0) == 0) {
                std::cout << "Populating initial demonstration scenario...\n";
                manager.populateDemoScenario();
            }
        }

        httplib::Server svr;
        g_server = &svr;

        std::signal(SIGINT, handleSignal);
        std::signal(SIGTERM, handleSignal);

        // Serve static frontend files
        if (!svr.set_mount_point("/", frontendDir)) {
            std::cerr << "WARNING: Could not mount frontend directory: " << frontendDir << "\n";
        }
        svr.set_file_extension_and_mimetype_mapping("html", "text/html; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("css", "text/css; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("js", "application/javascript; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("json", "application/json; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("svg", "image/svg+xml");

        sps::registerApiRoutes(svr, manager);

        std::cout << "Server running at  : http://" << host << ":" << port << "\n";
        std::cout << "Press Ctrl+C to stop.\n";
        std::cout << "--------------------------------------------------------\n";
        std::cout.flush();

        if (!svr.listen(host, port)) {
            std::cerr << "ERROR: Failed to bind to " << host << ":" << port << "\n";
            return 1;
        }
    } catch (const std::exception& e) {
        std::cerr << "FATAL ERROR: " << e.what() << "\n";
        return 1;
    }

    return 0;
}
