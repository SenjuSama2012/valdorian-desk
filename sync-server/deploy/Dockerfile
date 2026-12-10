# syntax=docker/dockerfile:1
# Multi-stage hardened container build for valdorian-sync (non-root USER 65532:65532)
FROM rust:1.88-alpine@sha256:9dfaae478ecd298b6b5a039e1f2cc4fc040fc818a2de9aa78fa714dea036574d AS builder
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY src ./src
RUN cargo build --release --locked

FROM alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab AS runtime
RUN mkdir -p /data && chown 65532:65532 /data && chmod 0700 /data
COPY --from=builder /src/target/release/valdorian-sync /usr/local/bin/valdorian-sync
USER 65532:65532
ENV VALDORIAN_DATA_DIR=/data
ENV VALDORIAN_BIND_ADDR=0.0.0.0:8742
EXPOSE 8742
VOLUME ["/data"]
ENTRYPOINT ["/usr/local/bin/valdorian-sync"]
