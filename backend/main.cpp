#ifdef _WIN32
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#endif

#include <csignal>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <sstream>
#include <string>

#include "httplib.h"
#include "managers/AuthManager.h"
#include "managers/ParkingManager.h"
#include "managers/PaymentManager.h"
#include "routes/ApiRoutes.h"

namespace {
httplib::Server* g_server = nullptr;

void handleSignal(int) {
    if (g_server != nullptr) {
        g_server->stop();
    }
}

void serveHtmlFile(const std::string& path, httplib::Response& res) {
    std::ifstream ifs(path, std::ios::in | std::ios::binary);
    if (!ifs.is_open()) {
        res.status = 404;
        res.set_content("Page not found", "text/plain");
        return;
    }
    std::ostringstream ss;
    ss << ifs.rdbuf();
    res.status = 200;
    res.set_header("X-Content-Type-Options", "nosniff");
    res.set_header("X-Frame-Options", "SAMEORIGIN");
    res.set_header("Referrer-Policy", "strict-origin-when-cross-origin");
    res.set_header("Content-Security-Policy",
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline'; "
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "img-src 'self' data: blob:; "
        "connect-src 'self'; "
        "frame-ancestors 'self'; "
        "base-uri 'self'; "
        "form-action 'self'");
    res.set_content(ss.str(), "text/html; charset=utf-8");
}
} // namespace

int main(int argc, char* argv[]) {
    std::string host = "127.0.0.1";
    int port = 8080;
    std::string dataDir = "data";
    std::string frontendDir = "frontend";

    if (const char* envPort = std::getenv("PORT"); envPort && *envPort) {
        port = std::stoi(envPort);
    }
    if (const char* envData = std::getenv("DATA_DIR"); envData && *envData) {
        dataDir = envData;
    }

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
    std::cout << "  Park-Smart — Smart Parking Allocation (C++17)         \n";
    std::cout << "  Auth: Argon2id | Custom DS: Hash, List, Queue, Heap   \n";
    std::cout << "========================================================\n";
    std::cout << "Data directory     : " << std::filesystem::absolute(dataDir).string() << "\n";
    std::cout << "Frontend directory : " << std::filesystem::absolute(frontendDir).string() << "\n";

    try {
        sps::ParkingManager manager(dataDir);
        sps::AuthManager auth(dataDir);
        sps::PaymentManager payments(dataDir);

        // Seed realistic initial state if fresh workspace
        if (manager.activeVehicleCount() == 0 && !std::filesystem::exists(dataDir + "/history.json")) {
            std::cout << "Initializing fresh workspace with sample demonstration data...\n";
            manager.populateDemoScenario();
        } else if (manager.activeVehicleCount() == 0) {
            auto hist = manager.getHistory();
            if (hist.value("totalRecords", 0) == 0) {
                manager.populateDemoScenario();
            }
        }

        httplib::Server svr;
        g_server = &svr;

        std::signal(SIGINT, handleSignal);
        std::signal(SIGTERM, handleSignal);

        // Static assets (CSS, JS, vendor libs) mounted under /assets, /css, /js
        svr.set_mount_point("/css", frontendDir + "/css");
        svr.set_mount_point("/js", frontendDir + "/js");
        svr.set_mount_point("/assets", frontendDir + "/assets");

        svr.set_file_extension_and_mimetype_mapping("html", "text/html; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("css", "text/css; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("js", "application/javascript; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("json", "application/json; charset=utf-8");
        svr.set_file_extension_and_mimetype_mapping("svg", "image/svg+xml");
        svr.set_file_extension_and_mimetype_mapping("jpg", "image/jpeg");
        svr.set_file_extension_and_mimetype_mapping("jpeg", "image/jpeg");
        svr.set_file_extension_and_mimetype_mapping("png", "image/png");

        // Clean multi-page SPA routing
        svr.Get("/", [frontendDir](const httplib::Request&, httplib::Response& res) {
            serveHtmlFile(frontendDir + "/landing.html", res);
        });
        svr.Get("/favicon.ico", [frontendDir](const httplib::Request&, httplib::Response& res) {
            std::ifstream ifs(frontendDir + "/assets/favicon.svg", std::ios::in | std::ios::binary);
            if (!ifs.is_open()) {
                res.status = 404;
                return;
            }
            std::ostringstream ss;
            ss << ifs.rdbuf();
            res.status = 200;
            res.set_header("Cache-Control", "public, max-age=86400");
            res.set_content(ss.str(), "image/svg+xml");
        });
        svr.Get("/login", [frontendDir](const httplib::Request&, httplib::Response& res) {
            serveHtmlFile(frontendDir + "/auth.html", res);
        });
        svr.Get("/register", [frontendDir](const httplib::Request&, httplib::Response& res) {
            serveHtmlFile(frontendDir + "/auth.html", res);
        });
        svr.Get("/dashboard", [](const httplib::Request&, httplib::Response& res) {
            res.set_redirect("/login", 302);
        });
        svr.Get("/user", [](const httplib::Request&, httplib::Response& res) {
            res.set_redirect("/user/dashboard", 302);
        });
        svr.Get(R"(/user(/.*)?)", [frontendDir](const httplib::Request&, httplib::Response& res) {
            serveHtmlFile(frontendDir + "/user.html", res);
        });
        svr.Get("/admin", [](const httplib::Request&, httplib::Response& res) {
            res.set_redirect("/admin/dashboard", 302);
        });
        svr.Get(R"(/admin(/.*)?)", [frontendDir](const httplib::Request&, httplib::Response& res) {
            serveHtmlFile(frontendDir + "/admin.html", res);
        });

        sps::registerApiRoutes(svr, manager, auth, payments);

        std::cout << "Server running at  : http://" << host << ":" << port << "\n";
        std::cout << "  Landing page     : http://" << host << ":" << port << "/\n";
        std::cout << "  Login / Register : http://" << host << ":" << port << "/login\n";
        std::cout << "  User Portal      : http://" << host << ":" << port << "/user/dashboard\n";
        std::cout << "  Admin Portal     : http://" << host << ":" << port << "/admin/dashboard\n";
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
