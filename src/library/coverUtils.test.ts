import { describe, expect, test } from "bun:test";
import {
  computePdfCoverScale,
  createSafeCoverBlob,
  extractCoverFromBlobUrl,
  MAX_COVER_UPLOAD_BYTES,
  MAX_PDF_COVER_CANVAS_PX,
  validateCoverImageBytes,
} from "./coverUtils";

describe("coverUtils", () => {
  test("validateCoverImageBytes accepts valid PNG, JPEG, and WebP magic bytes", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const webp = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);

    expect(validateCoverImageBytes(png)).toBe("image/png");
    expect(validateCoverImageBytes(jpeg)).toBe("image/jpeg");
    expect(validateCoverImageBytes(webp)).toBe("image/webp");
  });

  test("validateCoverImageBytes rejects empty, SVG, HTML, truncated, and >5 MiB payloads", () => {
    expect(validateCoverImageBytes(new Uint8Array(0))).toBeNull();
    expect(validateCoverImageBytes(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"))).toBeNull();
    expect(validateCoverImageBytes(new TextEncoder().encode("<!DOCTYPE html><html></html>"))).toBeNull();
    // RIFF header without WEBP signature
    expect(
      validateCoverImageBytes(
        new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20]),
      ),
    ).toBeNull();
    // Truncated PNG (only 3 bytes)
    expect(validateCoverImageBytes(new Uint8Array([0x89, 0x50, 0x4e]))).toBeNull();

    // Exactly 5 MiB valid PNG is accepted
    const atLimit = new Uint8Array(MAX_COVER_UPLOAD_BYTES);
    atLimit.set([0x89, 0x50, 0x4e, 0x47]);
    expect(validateCoverImageBytes(atLimit)).toBe("image/png");

    // 5 MiB + 1 byte is rejected
    const overLimit = new Uint8Array(MAX_COVER_UPLOAD_BYTES + 1);
    overLimit.set([0x89, 0x50, 0x4e, 0x47]);
    expect(validateCoverImageBytes(overLimit)).toBeNull();
  });

  test("createSafeCoverBlob assigns detected MIME type and rejects invalid bytes", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1]);
    const blob = createSafeCoverBlob(jpeg);
    expect(blob).not.toBeNull();
    expect(blob?.type).toBe("image/jpeg");
    expect(blob?.size).toBe(4);

    expect(createSafeCoverBlob(new TextEncoder().encode("<svg></svg>"))).toBeNull();
  });

  test("extractCoverFromBlobUrl rejects non-blob URLs without fetching", async () => {
    expect(await extractCoverFromBlobUrl("https://evil.example/cover.png")).toBeNull();
    expect(await extractCoverFromBlobUrl("http://127.0.0.1:8080/cover.jpg")).toBeNull();
    expect(await extractCoverFromBlobUrl("data:image/png;base64,iVBORw0KGgo=")).toBeNull();
  });

  test("computePdfCoverScale caps scale at 0.6 and prevents canvas exceeding 1024px", () => {
    // Standard US Letter (612 x 792 pt): 1024 / 792 = 1.29 -> capped at 0.6
    expect(computePdfCoverScale(612, 792)).toBe(0.6);

    // Huge MediaBox (10000 x 8000 pt): 1024 / 10000 = 0.1024 -> canvas max dim <= 1024
    const hugeScale = computePdfCoverScale(10000, 8000);
    expect(hugeScale).toBeCloseTo(MAX_PDF_COVER_CANVAS_PX / 10000, 6);
    expect(Math.round(10000 * hugeScale)).toBeLessThanOrEqual(MAX_PDF_COVER_CANVAS_PX);

    // Invalid dimensions return 0
    expect(computePdfCoverScale(0, 500)).toBe(0);
    expect(computePdfCoverScale(-100, 500)).toBe(0);
    expect(computePdfCoverScale(Number.NaN, 500)).toBe(0);
  });
});
