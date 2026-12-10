# syntax=docker/dockerfile:1
# Multi-stage hardened container build for valdorian-sync (non-root USER 65532:65532)
FROM rust:1.88-alpine AS builder
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM alpine:3.21 AS runtime
RUN mkdir -p /data && chown 65532:65532 /data && chmod 0700 /data
COPY --from=builder /src/target/release/valdorian-sync /usr/local/bin/valdorian-sync
USER 65532:65532
ENV VALDORIAN_DATA_DIR=/data
ENV VALDORIAN_BIND_ADDR=0.0.0.0:8742
EXPOSE 8742
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/valdorian-sync"]
