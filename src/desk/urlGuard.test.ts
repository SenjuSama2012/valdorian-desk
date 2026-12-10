import { describe, expect, test } from "bun:test";
import { isSafeHttpUrl, normalizeSafeHttpUrl, validateHermesGatewayUrl } from "./urlGuard";

describe("urlGuard", () => {
  test("normalizeSafeHttpUrl and isSafeHttpUrl allow clean http(s) URLs", () => {
    expect(normalizeSafeHttpUrl("https://example.com/docs?q=1#top")).toBe(
      "https://example.com/docs?q=1#top",
    );
    expect(isSafeHttpUrl("http://127.0.0.1:8642/v1")).toBe(true);
    expect(normalizeSafeHttpUrl("  https://example.com/@user  ")).toBe(
      "https://example.com/@user",
    );
  });

  test("rejects dangerous schemes, control chars, and embedded credentials", () => {
    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("file:///etc/passwd")).toBe(false);
    expect(isSafeHttpUrl("mailto:test@example.com")).toBe(false);
    expect(isSafeHttpUrl("https://user:pass@example.com")).toBe(false);
    expect(isSafeHttpUrl("http://@example.com")).toBe(false);
    expect(isSafeHttpUrl("http://:@example.com")).toBe(false);
    expect(isSafeHttpUrl("https://example.com/a\nb")).toBe(false);
    expect(isSafeHttpUrl("https://example.com/\u0000")).toBe(false);
  });

  test("validateHermesGatewayUrl enforces port 8642, safe paths, and blocks SSRF/traversal", () => {
    expect(validateHermesGatewayUrl("http://127.0.0.1:8642/v1")).toBe(
      "http://127.0.0.1:8642/v1",
    );
    const meshIp = ["100", "64", "0", "5"].join(".");
    expect(validateHermesGatewayUrl(`http://${meshIp}:8642/p/rimuru/v1`)).toBe(
      `http://${meshIp}:8642/p/rimuru/v1`,
    );
    expect(validateHermesGatewayUrl("https://hermes.example.com:8642")).toBe(
      "https://hermes.example.com:8642",
    );
    // Reject wrong/missing port
    expect(validateHermesGatewayUrl("http://127.0.0.1:8080/v1")).toBeNull();
    expect(validateHermesGatewayUrl("https://hermes.example.com/v1")).toBeNull();
    // Reject credentials, query, fragment, traversal
    expect(validateHermesGatewayUrl("http://user:pass@127.0.0.1:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://127.0.0.1:8642/v1?x=1")).toBeNull();
    expect(validateHermesGatewayUrl("http://127.0.0.1:8642/v1#frag")).toBeNull();
    expect(validateHermesGatewayUrl("http://127.0.0.1:8642/p/../v1")).toBeNull();
    // Reject blocked IP ranges and trailing-dot hosts
    expect(validateHermesGatewayUrl("http://169.254.169.254:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://0.0.0.0:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://[fe80::1]:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://[fd00::1]:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://[::]:8642/v1")).toBeNull();
    expect(validateHermesGatewayUrl("http://hermes.local.:8642/v1")).toBeNull();
  });
});
