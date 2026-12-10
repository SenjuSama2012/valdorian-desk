import { describe, expect, test } from "bun:test";
import {
  buildSandboxedPreviewSrcDoc,
  MAX_PREVIEW_SRCDOC_BYTES,
  PREVIEW_CSP,
} from "./previewSrcDoc";

describe("buildSandboxedPreviewSrcDoc", () => {
  test("wraps HTML with deterministic strict CSP meta tag", () => {
    const doc = buildSandboxedPreviewSrcDoc("<h1>Hello</h1>");
    expect(doc).toStartWith("<!DOCTYPE html><html><head><meta charset=\"utf-8\">");
    expect(doc).toContain(`<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`);
    expect(doc).toContain("<body><h1>Hello</h1></body></html>");
  });

  test("strips script, iframe, object, embed, base, and meta refresh tags case-insensitively", () => {
    const hostile = [
      `<META HTTP-EQUIV=refresh CONTENT="0;url=https://evil.example">`,
      `<meta http-equiv='Refresh' content='1;url=https://evil.example' />`,
      `<BASE href="https://evil.example/">`,
      `<ScRiPt>alert(1)</ScRiPt>`,
      `<iframe src="https://evil.example">fallback</iframe>`,
      `<object data="evil.swf"></object>`,
      `<embed src="evil.swf" />`,
      `<p>Safe content</p>`,
    ].join("\n");

    const doc = buildSandboxedPreviewSrcDoc(hostile);
    expect(doc.toLowerCase()).not.toContain("<script");
    expect(doc.toLowerCase()).not.toContain("<iframe");
    expect(doc.toLowerCase()).not.toContain("<object");
    expect(doc.toLowerCase()).not.toContain("<embed");
    expect(doc.toLowerCase()).not.toContain("<base");
    expect(doc.toLowerCase()).not.toContain("refresh");
    expect(doc).toContain("<p>Safe content</p>");
  });

  test("strips inline on* event handler attributes (#49)", () => {
    const doc = buildSandboxedPreviewSrcDoc(
      `<button onclick="alert(1)" onError='alert(2)' onmouseover=alert(3)>Click</button>`,
    );
    expect(doc.toLowerCase()).not.toContain("onclick");
    expect(doc.toLowerCase()).not.toContain("onerror");
    expect(doc.toLowerCase()).not.toContain("onmouseover");
    expect(doc).toContain(">Click</button>");
  });

  test("caps oversized preview inputs at 256 KiB before wrapping", () => {
    const huge = "x".repeat(MAX_PREVIEW_SRCDOC_BYTES + 10_000);
    const doc = buildSandboxedPreviewSrcDoc(huge);
    const bytes = new TextEncoder().encode(doc).byteLength;
    expect(bytes).toBeLessThan(MAX_PREVIEW_SRCDOC_BYTES + 512);
  });
});
