import { describe, expect, test } from "bun:test";
import { lockDeskNow } from "@/App";
import { createPreviewDeskClient } from "@/desk/previewAdapter";
import {
  countWebviewOcclusions,
  DISMISS_PRIORITY,
  pickHighestDismiss,
  type DismissEntry,
} from "@/hooks/use-global-shortcuts";
import { createWebviewController, sanitizeWebviewError } from "./EmbeddedWebviewDock";

describe("DismissStack occlusion & LIFO tie-breaking", () => {
  test("counts blockingModal and explicit occludesWebview layers, ignoring activeTurnStop and searchBar", () => {
    const entries: DismissEntry[] = [
      { id: "mcp", priority: DISMISS_PRIORITY.blockingModal, dismiss: () => undefined },
      {
        id: "agent-drawer",
        priority: DISMISS_PRIORITY.agentDrawer,
        dismiss: () => undefined,
        occludesWebview: true,
      },
      {
        id: "calibre-settings",
        priority: DISMISS_PRIORITY.contextMenu,
        dismiss: () => undefined,
        occludesWebview: true,
      },
      { id: "active-stop", priority: DISMISS_PRIORITY.activeTurnStop, dismiss: () => undefined },
      { id: "search-bar", priority: DISMISS_PRIORITY.searchBar, dismiss: () => undefined },
    ];
    expect(countWebviewOcclusions(entries)).toBe(3);

    expect(
      countWebviewOcclusions([
        { id: "active-stop", priority: DISMISS_PRIORITY.activeTurnStop, dismiss: () => undefined },
        { id: "search-bar", priority: DISMISS_PRIORITY.searchBar, dismiss: () => undefined },
      ]),
    ).toBe(0);
  });

  test("pickHighestDismiss breaks equal-priority ties in LIFO order", () => {
    const picked = pickHighestDismiss([
      { id: "older", priority: DISMISS_PRIORITY.agentDrawer, dismiss: () => undefined },
      { id: "newer", priority: DISMISS_PRIORITY.agentDrawer, dismiss: () => undefined },
    ]);
    expect(picked?.id).toBe("newer");
  });
});

describe("createWebviewController", () => {
  test("rejects unsafe URLs before calling host open", async () => {
    const host = createPreviewDeskClient();
    let opened = 0;
    host.researchBrowserOpen = async () => {
      opened += 1;
      return "embedded";
    };
    const errors: string[] = [];
    const ctrl = createWebviewController({
      host,
      slot: "research",
      getRect: () => ({ x: 0, y: 0, width: 400, height: 500, viewportWidth: 1280, viewportHeight: 800 }),
      getOcclusionCount: () => 0,
      onModeChange: () => undefined,
      onError: (msg) => errors.push(msg),
    });

    await ctrl.open("javascript:alert(1)");
    await ctrl.open("file:///etc/passwd");
    expect(opened).toBe(0);
    expect(errors.length).toBe(2);
  });

  test("parks webview warm if disposed while open() is in flight", async () => {
    const host = createPreviewDeskClient();
    let resolveOpen: ((mode: "embedded") => void) | null = null;
    const parkCalls: boolean[] = [];
    let closeCalls = 0;
    host.researchBrowserOpen = () =>
      new Promise((resolve) => {
        resolveOpen = resolve;
      });
    host.researchBrowserPark = async (clearPage) => {
      parkCalls.push(clearPage);
    };
    host.researchBrowserClose = async () => {
      closeCalls += 1;
    };

    const ctrl = createWebviewController({
      host,
      slot: "research",
      getRect: () => ({ x: 0, y: 0, width: 400, height: 500, viewportWidth: 1280, viewportHeight: 800 }),
      getOcclusionCount: () => 0,
      onModeChange: () => undefined,
      onError: () => undefined,
    });

    const openPromise = ctrl.open("https://example.test");
    ctrl.dispose(); // triggers immediate warm park(false)
    expect(parkCalls).toEqual([false]);
    expect(closeCalls).toBe(0);

    resolveOpen?.("embedded");
    await openPromise;
    // In-flight resolution sees !mounted and parks warm again without destroying WebKitWebProcess
    expect(parkCalls).toEqual([false, false]);
    expect(closeCalls).toBe(0);
  });

  test("recovers cleanly after React StrictMode dispose() -> mount() cycle", async () => {
    const host = createPreviewDeskClient();
    let modes: Array<string | null> = [];
    host.researchBrowserOpen = async () => "embedded";
    host.researchBrowserSetVisible = async () => undefined;

    const ctrl = createWebviewController({
      host,
      slot: "research",
      getRect: () => ({ x: 0, y: 0, width: 400, height: 500, viewportWidth: 1280, viewportHeight: 800 }),
      getOcclusionCount: () => 0,
      onModeChange: (m) => modes.push(m),
      onError: () => undefined,
    });

    // Simulate StrictMode unmount -> remount
    ctrl.dispose();
    ctrl.mount();

    await ctrl.open("https://example.com");
    expect(ctrl.getMode()).toBe("embedded");
    expect(modes).toEqual(["embedded"]);
  });

  test("deduplicates setVisible calls and responds to occlusion count changes", async () => {
    const host = createPreviewDeskClient();
    const visibleCalls: boolean[] = [];
    host.calibreBrowserOpen = async () => "embedded";
    host.calibreBrowserSetVisible = async (visible) => {
      visibleCalls.push(visible);
    };

    let occlusions = 0;
    const ctrl = createWebviewController({
      host,
      slot: "calibre",
      getRect: () => ({ x: 0, y: 0, width: 800, height: 600, viewportWidth: 1280, viewportHeight: 800 }),
      getOcclusionCount: () => occlusions,
      onModeChange: () => undefined,
      onError: () => undefined,
    });

    await ctrl.open("https://books.example.com");
    expect(visibleCalls).toEqual([true]);

    // Same occlusion count -> deduplicated (no IPC spam)
    ctrl.reconcileVisibility(false);
    expect(visibleCalls).toEqual([true]);

    // Overlay opens -> hides webview once
    occlusions = 1;
    ctrl.reconcileVisibility(false);
    ctrl.reconcileVisibility(false);
    expect(visibleCalls).toEqual([true, false]);

    // Overlay closes -> restores webview once
    occlusions = 0;
    ctrl.reconcileVisibility(false);
    expect(visibleCalls).toEqual([true, false, true]);
  });

  test("strips URL userinfo and query parameters from webview error messages", () => {
    const sanitized = sanitizeWebviewError(
      "Failed to load https://alice:secret@books.example.com/read?token=abc123#page2",
    );
    expect(sanitized).not.toContain("secret");
    expect(sanitized).not.toContain("token=abc123");
    expect(sanitized).toContain("https://books.example.com/read");
  });

  test("forwards forceWindow and viewport dimensions on research slot, preserves window mode on external URL sync, and syncs bounds only when embedded", async () => {
    const host = createPreviewDeskClient();
    const openCalls: Array<{
      url: string;
      forceWindow: boolean | undefined;
      viewportWidth: number | undefined;
      viewportHeight: number | undefined;
    }> = [];
    const boundsCalls: Array<{
      x: number;
      y: number;
      width: number;
      height: number;
      viewportWidth: number | undefined;
      viewportHeight: number | undefined;
    }> = [];
    let rect = {
      x: 100,
      y: 80,
      width: 460,
      height: 640,
      viewportWidth: 1536,
      viewportHeight: 864,
    };

    host.researchBrowserOpen = async (
      url,
      _x,
      _y,
      _w,
      _h,
      forceWindow,
      viewportWidth,
      viewportHeight,
    ) => {
      openCalls.push({ url, forceWindow, viewportWidth, viewportHeight });
      return forceWindow ? "window" : "embedded";
    };
    host.researchBrowserBounds = async (x, y, width, height, viewportWidth, viewportHeight) => {
      boundsCalls.push({ x, y, width, height, viewportWidth, viewportHeight });
    };

    const ctrl = createWebviewController({
      host,
      slot: "research",
      getRect: () => rect,
      getOcclusionCount: () => 0,
      onModeChange: () => undefined,
      onError: () => undefined,
    });

    await ctrl.open("https://grokipedia.com/", false);
    expect(ctrl.getMode()).toBe("embedded");
    expect(openCalls[0]).toEqual({
      url: "https://grokipedia.com/",
      forceWindow: false,
      viewportWidth: 1536,
      viewportHeight: 864,
    });

    rect = {
      x: 240,
      y: 90,
      width: 520,
      height: 640,
      viewportWidth: 1536,
      viewportHeight: 864,
    };
    ctrl.syncBounds();
    expect(boundsCalls).toEqual([
      { x: 240, y: 90, width: 520, height: 640, viewportWidth: 1536, viewportHeight: 864 },
    ]);

    // Pop out to companion window
    await ctrl.open("https://grokipedia.com/", true);
    expect(ctrl.getMode()).toBe("window");
    expect(openCalls[1]).toEqual({
      url: "https://grokipedia.com/",
      forceWindow: true,
      viewportWidth: 1536,
      viewportHeight: 864,
    });

    // External navigation inside companion window updates lastOpenedUrl without auto-redocking
    ctrl.syncExternalUrl("https://grokipedia.com/wiki/Stoicism");
    expect(ctrl.getLastOpenedUrl()).toBe("https://grokipedia.com/wiki/Stoicism");
    expect(ctrl.getMode()).toBe("window");

    // syncBounds is a no-op when popped out in companion window mode
    ctrl.syncBounds();
    expect(boundsCalls).toHaveLength(1);
  });

  test("overlapping open() calls never park/close when the superseded first open resolves", async () => {
    const host = createPreviewDeskClient();
    const resolvers: Array<(mode: "embedded" | "window") => void> = [];
    let closeCalls = 0;
    const parkCalls: boolean[] = [];
    const modes: Array<string | null> = [];

    host.researchBrowserOpen = () =>
      new Promise((resolve) => {
        resolvers.push(resolve);
      });
    host.researchBrowserPark = async (clearPage) => {
      parkCalls.push(clearPage);
    };
    host.researchBrowserClose = async () => {
      closeCalls += 1;
    };
    host.researchBrowserSetVisible = async () => undefined;

    const ctrl = createWebviewController({
      host,
      slot: "research",
      getRect: () => ({
        x: 0,
        y: 0,
        width: 480,
        height: 600,
        viewportWidth: 1920,
        viewportHeight: 1080,
      }),
      getOcclusionCount: () => 0,
      onModeChange: (m) => modes.push(m),
      onError: () => undefined,
    });

    expect(ctrl.isOpening()).toBe(false);
    const first = ctrl.open("https://example.test/one", false);
    expect(ctrl.isOpening()).toBe(true);
    const second = ctrl.open("https://example.test/two", false);
    expect(ctrl.isOpening()).toBe(true);
    expect(resolvers.length).toBe(2);

    // First (superseded) open resolves — must NOT call closeSlot() or parkSlot()
    resolvers[0]?.("embedded");
    await first;
    expect(closeCalls).toBe(0);
    expect(parkCalls).toEqual([]);
    expect(ctrl.isOpening()).toBe(true);
    expect(ctrl.getMode()).toBeNull();

    // Second (winning) open resolves — sets mode cleanly
    resolvers[1]?.("embedded");
    await second;
    expect(closeCalls).toBe(0);
    expect(parkCalls).toEqual([]);
    expect(ctrl.isOpening()).toBe(false);
    expect(ctrl.getMode()).toBe("embedded");
    expect(modes).toEqual(["embedded"]);

    // Explicit park(true) while a third open() is in flight parks warm when it resolves
    const third = ctrl.open("https://example.test/three", false);
    expect(ctrl.isOpening()).toBe(true);
    await ctrl.park(true);
    expect(parkCalls).toEqual([true]);
    expect(ctrl.isOpening()).toBe(false);

    resolvers[2]?.("embedded");
    await third;
    expect(parkCalls).toEqual([true, false]);
    expect(closeCalls).toBe(0);
    expect(ctrl.getMode()).toBeNull();
  });
});

describe("lockDeskNow", () => {
  test("closes both native webviews BEFORE invoking localLockLockNow and guards re-entrancy", async () => {
    const host = createPreviewDeskClient();
    const order: string[] = [];
    let releaseClose: (() => void) | null = null;

    host.researchBrowserClose = () =>
      new Promise<void>((resolve) => {
        order.push("research-close");
        releaseClose = resolve;
      });
    host.calibreBrowserClose = async () => {
      order.push("calibre-close");
    };
    host.localLockLockNow = async () => {
      order.push("lock-now");
    };

    const p1 = lockDeskNow(host);
    const p2 = lockDeskNow(host); // re-entrant call shares in-flight promise
    expect(p1).toBe(p2);

    releaseClose?.();
    await p1;

    expect(order.indexOf("research-close")).toBeLessThan(order.indexOf("lock-now"));
    expect(order.indexOf("calibre-close")).toBeLessThan(order.indexOf("lock-now"));
    expect(order.filter((item) => item === "lock-now").length).toBe(1);
  });
});
