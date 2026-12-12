import { describe, expect, test } from "bun:test";
import {
  createInProcessBus,
  parseCrashReportPayload,
  parseResearchUrlPayload,
} from "./eventBus";
import { createPreviewDeskClient } from "./previewAdapter";
import type { CrashReportDto } from "./types";

describe("eventBus & previewAdapter Phase 15A parity", () => {
  test("parseCrashReportPayload accepts valid CrashReportDto and rejects malformed payloads", () => {
    const valid: CrashReportDto = {
      id: "crash-001",
      kind: "webkit_crash_loop",
      occurredAt: "2026-12-12T18:00:00Z",
      appVersion: "1.2.3",
      os: "linux",
      slot: "lyceum-research",
      reason: "crashed",
      detail: "WebKit process terminated 3 times in 30s.",
      isWebkitCrash: true,
      promptRecovery: true,
    };

    expect(parseCrashReportPayload(valid)).toEqual(valid);

    // Optional nullable slot & reason normalize cleanly
    const rustPanic = parseCrashReportPayload({
      id: "crash-002",
      kind: "rust_panic",
      occurredAt: "2026-12-12T18:05:00Z",
      appVersion: "1.2.3",
      os: "linux",
      slot: null,
      reason: null,
      detail: "panic at src/main.rs:10",
      isWebkitCrash: false,
      promptRecovery: true,
    });
    expect(rustPanic).not.toBeNull();
    expect(rustPanic?.kind).toBe("rust_panic");
    expect(rustPanic?.slot).toBeNull();

    // Invalid kind, empty id, wrong field types, non-object
    expect(parseCrashReportPayload(null)).toBeNull();
    expect(parseCrashReportPayload("crash")).toBeNull();
    expect(parseCrashReportPayload({ ...valid, id: "   " })).toBeNull();
    expect(parseCrashReportPayload({ ...valid, kind: "unknown_kind" })).toBeNull();
    expect(parseCrashReportPayload({ ...valid, isWebkitCrash: "yes" })).toBeNull();
    expect(parseCrashReportPayload({ ...valid, slot: 42 })).toBeNull();
  });

  test("in-process bus delivers calibre-url and crash-captured events", () => {
    const bus = createInProcessBus();
    const urls: string[] = [];
    const crashes: string[] = [];

    const unsubUrl = bus.subscribe("calibre-url", (payload) => {
      if (payload.url) {
        urls.push(payload.url);
      }
    });
    const unsubCrash = bus.subscribe("crash-captured", (report) => {
      crashes.push(report.id);
    });

    const parsedUrl = parseResearchUrlPayload({ url: "https://books.example.test/read/42" });
    expect(parsedUrl).toEqual({ url: "https://books.example.test/read/42" });
    if (parsedUrl) {
      bus.emit("calibre-url", parsedUrl);
    }

    bus.emit("crash-captured", {
      id: "crash-live-1",
      kind: "webkit_process_terminated",
      occurredAt: "2026-12-12T18:10:00Z",
      appVersion: "1.2.3",
      os: "linux",
      slot: "main",
      reason: "crashed",
      detail: "Main webview crashed",
      isWebkitCrash: true,
      promptRecovery: true,
    });

    expect(urls).toEqual(["https://books.example.test/read/42"]);
    expect(crashes).toEqual(["crash-live-1"]);

    unsubUrl();
    unsubCrash();
  });

  test("previewAdapter implements update channels, warm-pool park, and crash report IPC", async () => {
    const desk = createPreviewDeskClient();

    const initialStatus = await desk.updateStatus();
    expect(initialStatus.channel).toBe("stable");
    expect(initialStatus.default_url).toBe(initialStatus.stable_url);
    expect(initialStatus.is_prerelease).toBe(false);
    expect(initialStatus.env_url_override).toBe(false);

    const nightlyStatus = await desk.setUpdateChannel("nightly");
    expect(nightlyStatus.channel).toBe("nightly");
    expect(nightlyStatus.default_url).toBe(nightlyStatus.nightly_url);

    const backToStable = await desk.setUpdateChannel("stable");
    expect(backToStable.channel).toBe("stable");
    expect(backToStable.default_url).toBe(backToStable.stable_url);

    // Park methods resolve cleanly
    await expect(desk.researchBrowserPark(false)).resolves.toBeUndefined();
    await expect(desk.researchBrowserPark(true)).resolves.toBeUndefined();
    await expect(desk.calibreBrowserPark(false)).resolves.toBeUndefined();
    await expect(desk.calibreBrowserPark(true)).resolves.toBeUndefined();

    // Crash report methods resolve cleanly
    expect(await desk.getPendingCrashReport()).toBeNull();
    await expect(desk.dismissCrashReport("crash-001")).resolves.toBeUndefined();
    await expect(desk.dismissCrashReport()).resolves.toBeUndefined();
  });
});
