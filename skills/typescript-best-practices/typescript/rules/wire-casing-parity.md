# Require a Wire-Casing Parity Test on Every Cross-Language DTO

Whenever a TypeScript DTO crosses a JSON or IPC boundary to another language (Rust, Go, Python, Java, C++), add an automated wire-casing parity test verifying exact field names (`snake_case` vs `camelCase`).

## Why

TypeScript types are erased at runtime. If a backend emits `created_at` while the frontend type declares `createdAt` (or vice versa), `tsc` passes with zero errors while the runtime silently reads `undefined`.

## Rule

Pair every cross-language DTO (and hand-authored `.d.ts` bridge declaration) with a runtime shape/parity test that asserts exact serialized key names against a fixture or round-trip serializer from the backend contract.
