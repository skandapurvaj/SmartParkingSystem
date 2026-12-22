FROM gcc:14

WORKDIR /app
COPY . .

RUN g++ -std=c++17 -O2 -pthread -Ithird_party -Ibackend backend/main.cpp -o smart_parking_server

CMD ["sh", "-c", "./smart_parking_server --host 0.0.0.0 --port ${PORT:-8080} --data-dir /app/data --frontend-dir /app/frontend"]
