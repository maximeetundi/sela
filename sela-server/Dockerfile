FROM rust:1.85-bookworm AS builder
WORKDIR /app

COPY bible-core ./bible-core
COPY sela-server ./sela-server

WORKDIR /app/sela-server
ENV CARGO_BUILD_JOBS=2
RUN cargo build --release

FROM debian:bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /app/sela-server/target/release/sela-server /usr/local/bin/sela-server
EXPOSE 8080
CMD ["sela-server"]
