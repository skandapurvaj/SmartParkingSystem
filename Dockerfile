FROM gcc:14

WORKDIR /app
COPY . .

# Compile vendored Argon2id reference C implementation + C++17 REST server
RUN gcc -O2 -pthread -Ithird_party/argon2 -c \
    third_party/argon2/argon2.c \
    third_party/argon2/core.c \
    third_party/argon2/encoding.c \
    third_party/argon2/ref.c \
    third_party/argon2/thread.c \
    third_party/argon2/blake2/blake2b.c \
 && g++ -std=c++17 -O2 -pthread -Ithird_party -Ithird_party/argon2 -Ibackend \
    backend/main.cpp argon2.o core.o encoding.o ref.o thread.o blake2b.o \
    -o smart_parking_server \
 && rm -f *.o

CMD ["sh", "-c", "./smart_parking_server --host 0.0.0.0 --port ${PORT:-8080} --data-dir ${DATA_DIR:-/app/data} --frontend-dir /app/frontend"]
