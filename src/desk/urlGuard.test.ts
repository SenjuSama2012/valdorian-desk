import { describe, expect, test } from "bun:test";
import {
  isSafeHttpUrl,
  normalizeSafeHttpUrl,
  resolveResearchInput,
  validateHermesGatewayUrl,
  validatePublicResearchUrl,
} from "./urlGuard";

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

  test("resolveResearchInput supports all 6 search engines, domains, benign colon queries, and blocks dangerous schemes/IPs", () => {
    // Explicit public URLs
    expect(resolveResearchInput("https://docs.example.test/guide", "duckduckgo")).toBe(
      "https://docs.example.test/guide",
    );
    expect(resolveResearchInput("docs.example.test/guide", "duckduckgo")).toBe(
      "https://docs.example.test/guide",
    );

    // All 6 search engines
    expect(resolveResearchInput("stoic philosophy", "duckduckgo")).toBe(
      "https://duckduckgo.com/?q=stoic%20philosophy",
    );
    expect(resolveResearchInput("stoic philosophy", "brave")).toBe(
      "https://search.brave.com/search?q=stoic%20philosophy",
    );
    expect(resolveResearchInput("stoic philosophy", "google")).toBe(
      "https://www.google.com/search?q=stoic%20philosophy",
    );
    expect(resolveResearchInput("stoic philosophy", "startpage")).toBe(
      "https://www.startpage.com/do/search?q=stoic%20philosophy",
    );
    expect(resolveResearchInput("stoic philosophy", "kagi")).toBe(
      "https://kagi.com/search?q=stoic%20philosophy",
    );
    expect(resolveResearchInput("stoic philosophy", "grokipedia")).toBe(
      "https://grokipedia.com/search?q=stoic%20philosophy",
    );

    // Benign colon search queries fall through to search encoding
    expect(resolveResearchInput("site:example.test stoicism", "duckduckgo")).toBe(
      "https://duckduckgo.com/?q=site%3Aexample.test%20stoicism",
    );
    expect(resolveResearchInput("filetype:pdf stoicism", "brave")).toBe(
      "https://search.brave.com/search?q=filetype%3Apdf%20stoicism",
    );
    expect(resolveResearchInput("std::vec", "duckduckgo")).toBe(
      "https://duckduckgo.com/?q=std%3A%3Avec",
    );

    // Dangerous / non-search schemes blocked (even with spaces or uppercase)
    expect(resolveResearchInput("javascript:alert(1)", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("JAVASCRIPT: alert(1)", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("file:///etc/hosts", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("data:text/html,<h1>x</h1>", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("vbscript:msgbox(1)", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("about:blank", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("tauri://localhost", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("ftp://files.example.test/a", "duckduckgo")).toBeNull();

    // Blocked loopback / link-local / metadata / credentials
    expect(resolveResearchInput("http://localhost:8080", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("127.0.0.1", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("169.254.169.254", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("http://0.0.0.0:3000", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("https://user:pass@docs.example.test", "duckduckgo")).toBeNull();

    // Empty, control chars, >2048 chars rejected
    expect(resolveResearchInput("   ", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("stoic\u0000query", "duckduckgo")).toBeNull();
    expect(resolveResearchInput("a".repeat(2049), "duckduckgo")).toBeNull();
  });

  test("validatePublicResearchUrl blocks RFC 1918, CGNAT, ULA, NAT64, and local domains", () => {
    expect(validatePublicResearchUrl("https://example.org/article")).toBe(
      "https://example.org/article",
    );
    const rfc1918a = ["192", "168", "1", "20"].join(".");
    const rfc1918b = ["10", "0", "0", "5"].join(".");
    const rfc1918c = ["172", "16", "0", "5"].join(".");
    const cgnat = ["100", "64", "0", "9"].join(".");
    expect(validatePublicResearchUrl(`http://${rfc1918a}/`)).toBeNull();
    expect(validatePublicResearchUrl(`http://${cgnat}/`)).toBeNull();
    expect(validatePublicResearchUrl(`http://${rfc1918b}/`)).toBeNull();
    expect(validatePublicResearchUrl(`http://${rfc1918c}/`)).toBeNull();
    expect(validatePublicResearchUrl("http://[fd00::1]/")).toBeNull();
    expect(validatePublicResearchUrl("http://[64:ff9b::1]/")).toBeNull();
    expect(validatePublicResearchUrl("http://[2002:c000:0201::]/")).toBeNull();
    expect(validatePublicResearchUrl("http://[::7f00:1]/")).toBeNull();
    expect(validatePublicResearchUrl("http://[2001:db8::1]/")).toBeNull();
    expect(validatePublicResearchUrl("http://[fec0::1]/")).toBeNull();
    expect(validatePublicResearchUrl("http://printer.local/")).toBeNull();
  });
});
