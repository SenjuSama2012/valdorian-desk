import { describe, expect, test } from "bun:test";
import {
  APP_ZOOM_DEFAULT,
  APP_ZOOM_MAX,
  APP_ZOOM_MIN,
  APP_ZOOM_STEP,
  DEFAULT_RESEARCH_SEARCH_ENGINE,
  MAX_AUDIO_SINK_NAME_CHARS,
  MAX_RECENT_CARDS,
  MAX_RECORD_ENTRIES,
  AGENT_DRAWER_WIDTH_DEFAULT,
  AGENT_DRAWER_WIDTH_MAX,
  AGENT_DRAWER_WIDTH_MIN,
  LYCEUM_DRAFTS_STORAGE_KEY,
  LYCEUM_SIDEBAR_WIDTH_DEFAULT,
  LYCEUM_SIDEBAR_WIDTH_MAX,
  LYCEUM_SIDEBAR_WIDTH_MIN,
  MAX_LYCEUM_SESSION_PANES,
  MAX_LYCEUM_SESSION_TABS,
  clampAgentDrawerWidth,
  clampAppZoom,
  clampLyceumSidebarWidth,
  parseLyceumSessionByStorage,
  parseLyceumTabRef,
  parseRoomUiState,
  recordRecentCard,
  safeParseRecord,
  sanitizeAudioSinkName,
  sanitizeLyceumActiveVaultId,
  setAppZoomState,
  setBrowserPreferredMode,
  setPdfTwoPageSpread,
  setPreferredAudioSinkName,
  setResearchSearchEngine,
  setTrayHintDismissed,
  setUltrawideStudio,
  setFactionMotion,
  stepAppZoom,
  toggleCollapsedKey,
  type RecentCardRef,
  type RoomUiState,
} from "./roomUiState";
import { parseAuthUpdatedPayload, parseNavigatePayload } from "./eventBus";
import { createPreviewDeskClient } from "./previewAdapter";

const isBool = (value: unknown): value is boolean => typeof value === "boolean";

describe("roomUiState prototype-pollution & schema hardening", () => {
  test("blocks __proto__, constructor, and prototype keys during safeParseRecord and parseRoomUiState", () => {
    const maliciousJson = JSON.stringify({
      collapsedBoardGroups: JSON.parse(
        '{"__proto__":true,"constructor":true,"prototype":true,"1":true,"ungrouped":false}',
      ),
      columnSortById: JSON.parse(
        '{"__proto__":"priority_asc","constructor":"due_asc","12":"title_asc","99":"invalid_mode"}',
      ),
      collapsedAssigneeGroups: JSON.parse('{"prototype":true,"agents":true}'),
      collapsedChatHosts: JSON.parse('{"constructor":true,"MainRig":true}'),
      chatAgentSort: "active_first",
      recentlyTouchedCards: [
        { boardId: 1, cardId: 42, touchedAt: 1000, title: "Secret Card Title Should Be Dropped" },
      ],
    });

    const parsed = parseRoomUiState(maliciousJson);

    expect(Object.hasOwn(parsed.collapsedBoardGroups, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedBoardGroups, "constructor")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedBoardGroups, "prototype")).toBe(false);
    expect(parsed.collapsedBoardGroups).toEqual({ "1": true, ungrouped: false });

    expect(Object.hasOwn(parsed.columnSortById, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.columnSortById, "constructor")).toBe(false);
    expect(parsed.columnSortById).toEqual({ "12": "title_asc" });

    expect(parsed.collapsedAssigneeGroups).toEqual({ agents: true });
    expect(parsed.collapsedChatHosts).toEqual({ MainRig: true });
    expect(parsed.chatAgentSort).toBe("active_first");

    // Verify RecentCardRef strips any extraneous plaintext fields like title
    expect(parsed.recentlyTouchedCards).toEqual([{ boardId: 1, cardId: 42, touchedAt: 1000 }]);
    expect(Object.keys(parsed.recentlyTouchedCards[0] ?? {})).toEqual([
      "boardId",
      "cardId",
      "touchedAt",
    ]);

    // Verify Object.prototype was not polluted
    expect(Object.hasOwn(Object.prototype, "polluted")).toBe(false);
  });

  test("toggleCollapsedKey ignores forbidden keys", () => {
    const base = { "1": true };
    expect(toggleCollapsedKey(base, "__proto__")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "constructor")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "prototype")).toEqual({ "1": true });
    expect(toggleCollapsedKey(base, "")).toEqual({ "1": true });

    expect(toggleCollapsedKey(base, "1")).toEqual({ "1": false });
    expect(toggleCollapsedKey(base, "2")).toEqual({ "1": true, "2": true });
  });

  test("recovers cleanly to defaults on corrupt JSON or wrong shapes", () => {
    const expected: RoomUiState = {
      collapsedBoardGroups: {},
      columnSortById: {},
      collapsedAssigneeGroups: {},
      collapsedChatHosts: {},
      collapsedGateways: {},
      collapsedMcpGateways: {},
      chatAgentSort: "recent",
      recentlyTouchedCards: [],
      pinnedModels: [],
      trayHintDismissed: false,
      appZoom: APP_ZOOM_DEFAULT,
      ultrawideStudio: false,
      factionMotion: true,
      ceremonies: true,
      pdfTwoPageSpread: null,
      preferredAudioSinkName: null,
      browserPreferredMode: {},
      researchSearchEngine: DEFAULT_RESEARCH_SEARCH_ENGINE,
      agentDrawerWidthPx: AGENT_DRAWER_WIDTH_DEFAULT,
      lyceumSidebarWidthPx: LYCEUM_SIDEBAR_WIDTH_DEFAULT,
      lyceumActiveVaultId: "desk",
      lyceumCollapsedFolders: {},
      lyceumTreeSort: "alpha_asc",
      lyceumSessionByStorage: {},
      lyceumPaperByPane: {},
      libraryStudyCoachAgentId: null,
      libraryResearchAgentId: null,
      calendarView: "month",
    };

    expect(parseRoomUiState(null)).toEqual(expected);
    expect(parseRoomUiState("")).toEqual(expected);
    expect(parseRoomUiState("{not valid json")).toEqual(expected);
    expect(parseRoomUiState("[]")).toEqual(expected);
    expect(parseRoomUiState('"just-a-string"')).toEqual(expected);
    expect(
      parseRoomUiState(
        JSON.stringify({
          collapsedBoardGroups: ["bad"],
          columnSortById: 123,
          chatAgentSort: "bogus",
          recentlyTouchedCards: [{ boardId: -1, cardId: 0, touchedAt: "nope" }],
        }),
      ),
    ).toEqual(expected);
  });

  test("enforces 256-entry cap on safeParseRecord and toggleCollapsedKey", () => {
    const oversized: Record<string, boolean> = {};
    for (let i = 0; i < 320; i += 1) {
      oversized[`k_${i}`] = i % 2 === 0;
    }

    const capped = safeParseRecord(oversized, isBool);
    expect(Object.keys(capped).length).toBe(MAX_RECORD_ENTRIES);

    const toggled = toggleCollapsedKey(capped, "brand_new_key");
    expect(Object.keys(toggled).length).toBe(MAX_RECORD_ENTRIES);
    expect(toggled.brand_new_key).toBe(true);
  });

  test("enforces MRU order, deduplication, and 8-item cap on recentlyTouchedCards", () => {
    let list: RecentCardRef[] = [];
    for (let i = 1; i <= 12; i += 1) {
      list = recordRecentCard(list, 1, i, i * 100);
    }

    expect(list.length).toBe(MAX_RECENT_CARDS);
    expect(list.map((entry) => entry.cardId)).toEqual([12, 11, 10, 9, 8, 7, 6, 5]);

    // Re-touching an existing card moves it to the front without duplicating
    list = recordRecentCard(list, 1, 8, 9999);
    expect(list.length).toBe(MAX_RECENT_CARDS);
    expect(list[0]).toEqual({ boardId: 1, cardId: 8, touchedAt: 9999 });
    expect(list.filter((entry) => entry.cardId === 8).length).toBe(1);

    // Invalid IDs are ignored
    const before = list;
    expect(recordRecentCard(list, 0, 99, 10_000)).toEqual(before);
    expect(recordRecentCard(list, 1, -5, 10_000)).toEqual(before);
  });

  test("validates and clamps appZoom, ultrawideStudio, pdfTwoPageSpread, preferredAudioSinkName, and browserPreferredMode", () => {
    expect(clampAppZoom(Number.NaN)).toBe(APP_ZOOM_DEFAULT);
    expect(clampAppZoom(Number.POSITIVE_INFINITY)).toBe(APP_ZOOM_DEFAULT);
    expect(clampAppZoom(Number.NEGATIVE_INFINITY)).toBe(APP_ZOOM_DEFAULT);
    expect(clampAppZoom("1.2")).toBe(APP_ZOOM_DEFAULT);
    expect(clampAppZoom(0.2)).toBe(APP_ZOOM_MIN);
    expect(clampAppZoom(3.5)).toBe(APP_ZOOM_MAX);
    expect(clampAppZoom(1.150000000001)).toBe(1.15);

    expect(sanitizeAudioSinkName("   USB DAC Speakers  ")).toBe("USB DAC Speakers");
    expect(sanitizeAudioSinkName("   ")).toBeNull();
    expect(sanitizeAudioSinkName("bad\x00sink")).toBeNull();
    expect(sanitizeAudioSinkName("bad\nsink")).toBeNull();
    expect(sanitizeAudioSinkName("bad\x7fsink")).toBeNull();
    expect(sanitizeAudioSinkName("a".repeat(MAX_AUDIO_SINK_NAME_CHARS + 1))).toBeNull();
    expect(sanitizeAudioSinkName("a".repeat(MAX_AUDIO_SINK_NAME_CHARS))).toBe(
      "a".repeat(MAX_AUDIO_SINK_NAME_CHARS),
    );

    const parsed = parseRoomUiState(
      JSON.stringify({
        appZoom: 1.35,
        ultrawideStudio: true,
        pdfTwoPageSpread: false,
        preferredAudioSinkName: "  Studio Monitors ",
        browserPreferredMode: JSON.parse(
          '{"__proto__":"window","constructor":"embedded","unknown":"window","research":"window","calibre":"embedded"}',
        ),
      }),
    );
    expect(parsed.appZoom).toBe(1.35);
    expect(parsed.ultrawideStudio).toBe(true);
    expect(parsed.pdfTwoPageSpread).toBe(false);
    expect(parsed.preferredAudioSinkName).toBe("Studio Monitors");
    expect(Object.hasOwn(parsed.browserPreferredMode, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.browserPreferredMode, "constructor")).toBe(false);
    expect(Object.keys(parsed.browserPreferredMode)).toEqual(["research", "calibre"]);
    expect(parsed.browserPreferredMode.research).toBe("window");
    expect(parsed.browserPreferredMode.calibre).toBe("embedded");

    const paperParsed = parseRoomUiState(
      JSON.stringify({
        lyceumPaperByPane: JSON.parse(
          '{"0":"ruled-linen","2":"slate-felt","99":"cotton-vellum","__proto__":"cotton-vellum","1":"clean-matte"}',
        ),
      }),
    );
    expect(Object.keys(paperParsed.lyceumPaperByPane).sort()).toEqual(["0", "2"]);
    expect(paperParsed.lyceumPaperByPane["0"]).toBe("ruled-linen");
    expect(paperParsed.lyceumPaperByPane["2"]).toBe("slate-felt");
    expect(Object.prototype.hasOwnProperty.call(paperParsed.lyceumPaperByPane, "99")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(paperParsed.lyceumPaperByPane, "1")).toBe(false);

    const invalid = parseRoomUiState(
      JSON.stringify({
        appZoom: null,
        ultrawideStudio: "yes",
        pdfTwoPageSpread: "true",
        preferredAudioSinkName: "ctrl\x1bchar",
        browserPreferredMode: { research: "external", calibre: 42 },
      }),
    );
    expect(invalid.appZoom).toBe(APP_ZOOM_DEFAULT);
    expect(invalid.ultrawideStudio).toBe(false);
    expect(invalid.pdfTwoPageSpread).toBeNull();
    expect(invalid.preferredAudioSinkName).toBeNull();
    expect(invalid.browserPreferredMode).toEqual({});
  });

  test("state mutation helpers update appZoom, ultrawideStudio, pdfTwoPageSpread, audio sink, and browserPreferredMode", () => {
    const zoomed = setAppZoomState(1.2);
    expect(zoomed.appZoom).toBe(1.2);
    const steppedUp = stepAppZoom(APP_ZOOM_STEP);
    expect(steppedUp.appZoom).toBe(1.25);
    const steppedDown = stepAppZoom(-APP_ZOOM_STEP);
    expect(steppedDown.appZoom).toBe(1.2);
    expect(setAppZoomState(1.0).appZoom).toBe(1.0);

    expect(setUltrawideStudio(true).ultrawideStudio).toBe(true);
    expect(setUltrawideStudio(false).ultrawideStudio).toBe(false);
    expect(setFactionMotion(false).factionMotion).toBe(false);
    expect(setFactionMotion(true).factionMotion).toBe(true);

    expect(setPdfTwoPageSpread(true).pdfTwoPageSpread).toBe(true);
    expect(setPdfTwoPageSpread(null).pdfTwoPageSpread).toBeNull();

    expect(setPreferredAudioSinkName("Headphones").preferredAudioSinkName).toBe("Headphones");
    expect(setPreferredAudioSinkName("bad\u0007name").preferredAudioSinkName).toBeNull();

    const modeState = setBrowserPreferredMode("research", "window");
    expect(modeState.browserPreferredMode.research).toBe("window");
    const modeState2 = setBrowserPreferredMode("calibre", "embedded");
    expect(modeState2.browserPreferredMode.calibre).toBe("embedded");

    // Restore clean defaults for subsequent tests
    setAppZoomState(APP_ZOOM_DEFAULT);
    setUltrawideStudio(false);
    setPdfTwoPageSpread(null);
    setPreferredAudioSinkName(null);
  });

  test("persists researchSearchEngine and falls back safely on invalid or prototype keys", () => {
    expect(parseRoomUiState(JSON.stringify({ researchSearchEngine: "kagi" })).researchSearchEngine).toBe(
      "kagi",
    );
    expect(
      parseRoomUiState(JSON.stringify({ researchSearchEngine: "grokipedia" })).researchSearchEngine,
    ).toBe("grokipedia");
    expect(
      parseRoomUiState(JSON.stringify({ researchSearchEngine: "__proto__" })).researchSearchEngine,
    ).toBe(DEFAULT_RESEARCH_SEARCH_ENGINE);
    expect(
      parseRoomUiState(JSON.stringify({ researchSearchEngine: "constructor" })).researchSearchEngine,
    ).toBe(DEFAULT_RESEARCH_SEARCH_ENGINE);
    expect(
      parseRoomUiState(JSON.stringify({ researchSearchEngine: "unknown-engine" })).researchSearchEngine,
    ).toBe(DEFAULT_RESEARCH_SEARCH_ENGINE);

    expect(setResearchSearchEngine("brave").researchSearchEngine).toBe("brave");
    expect(setResearchSearchEngine("startpage").researchSearchEngine).toBe("startpage");
    setResearchSearchEngine(DEFAULT_RESEARCH_SEARCH_ENGINE);
  });

  test("sanitizes trayHintDismissed and blocks prototype pollution in collapsedGateways and collapsedMcpGateways", () => {
    const parsed = parseRoomUiState(
      JSON.stringify({
        collapsedGateways: JSON.parse(
          '{"__proto__":true,"constructor":true,"prototype":true,"local":true,"remote":false}',
        ),
        collapsedMcpGateways: JSON.parse(
          '{"__proto__":true,"constructor":true,"prototype":true,"http://192.0.2.10:8642":true,"https://gateway.example.test:8642":false,"bad":"yes"}',
        ),
        trayHintDismissed: true,
      }),
    );
    expect(Object.hasOwn(parsed.collapsedGateways, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedGateways, "constructor")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedGateways, "prototype")).toBe(false);
    expect(parsed.collapsedGateways).toEqual({ local: true, remote: false });

    expect(Object.hasOwn(parsed.collapsedMcpGateways, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedMcpGateways, "constructor")).toBe(false);
    expect(Object.hasOwn(parsed.collapsedMcpGateways, "prototype")).toBe(false);
    expect(parsed.collapsedMcpGateways).toEqual({
      "http://192.0.2.10:8642": true,
      "https://gateway.example.test:8642": false,
    });
    expect(parsed.trayHintDismissed).toBe(true);

    const oversizedMcp: Record<string, boolean> = {};
    for (let i = 0; i < 300; i += 1) {
      oversizedMcp[`http://198.51.100.${i % 250}:${8642 + i}`] = i % 2 === 0;
    }
    const cappedMcp = parseRoomUiState(JSON.stringify({ collapsedMcpGateways: oversizedMcp }));
    expect(Object.keys(cappedMcp.collapsedMcpGateways).length).toBe(MAX_RECORD_ENTRIES);

    expect(parseRoomUiState(JSON.stringify({ trayHintDismissed: "yes" })).trayHintDismissed).toBe(
      false,
    );
    expect(setTrayHintDismissed(true).trayHintDismissed).toBe(true);
    expect(setTrayHintDismissed(false).trayHintDismissed).toBe(false);
  });
});

describe("system tray previewAdapter & eventBus parsers", () => {
  test("previewAdapter implements getTraySettings, setTraySettings, and quitApp", async () => {
    const desk = createPreviewDeskClient();
    expect(await desk.getTraySettings()).toEqual({
      close_to_tray: true,
      tray_available: false,
    });
    expect(await desk.setTraySettings(false)).toEqual({
      close_to_tray: false,
      tray_available: false,
    });
    expect(await desk.getTraySettings()).toEqual({
      close_to_tray: false,
      tray_available: false,
    });
    await expect(desk.quitApp()).resolves.toBeUndefined();
  });

  test("parseNavigatePayload enforces isSafeVoxRoute and parseAuthUpdatedPayload handles locked flag", () => {
    expect(parseNavigatePayload({ path: "/settings?section=account" })).toEqual({
      path: "/settings?section=account",
    });
    expect(parseNavigatePayload({ path: "//evil.example/settings" })).toBeNull();
    expect(parseNavigatePayload({ path: "/settings?section=..%2e%2e" })).toBeNull();
    expect(parseNavigatePayload({ path: "/unknown" })).toBeNull();
    expect(parseNavigatePayload(null)).toBeNull();

    expect(parseAuthUpdatedPayload({ locked: true })).toEqual({ locked: true });
    expect(parseAuthUpdatedPayload({ locked: false })).toEqual({ locked: false });
    expect(parseAuthUpdatedPayload(undefined)).toBeUndefined();
    expect(parseAuthUpdatedPayload({ locked: "yes" })).toBeUndefined();
  });

  test("clampAgentDrawerWidth enforces bounds and never inverts on narrow viewports", () => {
    expect(clampAgentDrawerWidth(500, 1280)).toBe(500);
    expect(clampAgentDrawerWidth(100, 1280)).toBe(AGENT_DRAWER_WIDTH_MIN);
    expect(clampAgentDrawerWidth(2000, 1280)).toBe(AGENT_DRAWER_WIDTH_MAX);
    expect(clampAgentDrawerWidth(Number.NaN, 1280)).toBe(AGENT_DRAWER_WIDTH_DEFAULT);
    // Viewport < 450px: max = floor(400 * 0.8) = 320 < 360; must clamp cleanly to 320
    expect(clampAgentDrawerWidth(500, 400)).toBe(320);
    expect(clampAgentDrawerWidth(200, 400)).toBe(320);
  });

  test("Wave 2 Lyceum RoomUiState clamping, activeVaultId, collapsedFolders, and treeSort", () => {
    expect(clampLyceumSidebarWidth(300, 1440)).toBe(300);
    expect(clampLyceumSidebarWidth(100, 1440)).toBe(LYCEUM_SIDEBAR_WIDTH_MIN);
    expect(clampLyceumSidebarWidth(900, 1440)).toBe(LYCEUM_SIDEBAR_WIDTH_MAX);
    expect(clampLyceumSidebarWidth(Number.NaN, 1440)).toBe(LYCEUM_SIDEBAR_WIDTH_DEFAULT);
    // Narrow viewport caps to 45% floored, never below min 220
    expect(clampLyceumSidebarWidth(400, 600)).toBe(270);
    expect(clampLyceumSidebarWidth(400, 400)).toBe(LYCEUM_SIDEBAR_WIDTH_MIN);

    expect(sanitizeLyceumActiveVaultId("vault-123")).toBe("vault-123");
    expect(sanitizeLyceumActiveVaultId("  ")).toBe("desk");
    expect(sanitizeLyceumActiveVaultId("bad\nid")).toBe("desk");
    expect(sanitizeLyceumActiveVaultId("x".repeat(200))).toBe("desk");

    const parsed = parseRoomUiState(
      JSON.stringify({
        lyceumSidebarWidthPx: 340,
        lyceumActiveVaultId: "vault-abc",
        lyceumCollapsedFolders: { "vault-abc:Research": true, __proto__: true },
        lyceumTreeSort: "mtime_desc",
      }),
    );
    expect(parsed.lyceumSidebarWidthPx).toBe(340);
    expect(parsed.lyceumActiveVaultId).toBe("vault-abc");
    expect(parsed.lyceumCollapsedFolders["vault-abc:Research"]).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(parsed.lyceumCollapsedFolders, "__proto__")).toBe(false);
    expect(parsed.lyceumTreeSort).toBe("mtime_desc");

    const fallback = parseRoomUiState(JSON.stringify({ lyceumTreeSort: "invalid" }));
    expect(fallback.lyceumTreeSort).toBe("alpha_asc");
  });

  test("validates lyceumSessionByStorage (panes, tab caps, traversal, prototype keys)", () => {
    expect(parseLyceumTabRef({ kind: "draft", draftId: 7 })).toEqual({ kind: "draft", draftId: 7 });
    expect(parseLyceumTabRef({ kind: "draft", draftId: 0 })).toBeNull();
    expect(parseLyceumTabRef({ kind: "draft", draftId: -3 })).toBeNull();
    expect(parseLyceumTabRef({ kind: "draft", draftId: 1.5 })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "notes/a.md" })).toEqual({
      kind: "vault",
      vaultId: "v1",
      relPath: "notes/a.md",
    });
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "", relPath: "a.md" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "__proto__", relPath: "a.md" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "../secret.md" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "/etc/passwd" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "a\\b.md" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "a\u0000b.md" })).toBeNull();
    expect(parseLyceumTabRef({ kind: "vault", vaultId: "v1", relPath: "a//b.md" })).toBeNull();

    const manyTabs = Array.from({ length: 30 }, (_, i) => ({ kind: "draft", draftId: i + 1 }));
    const raw = JSON.parse(
      JSON.stringify({
        __proto__: { panes: [] },
        constructor: { panes: [] },
        prototype: { panes: [] },
        [LYCEUM_DRAFTS_STORAGE_KEY]: {
          panes: [
            { tabs: manyTabs.slice(0, 14), activeKey: "draft:3" },
            { tabs: manyTabs.slice(14, 24), activeKey: "draft:999" },
            { tabs: manyTabs.slice(24, 28), activeKey: "draft:25" },
            { tabs: [{ kind: "draft", draftId: 99 }], activeKey: "draft:99" },
          ],
        },
        "vault-a": {
          panes: [
            {
              tabs: [
                { kind: "vault", vaultId: "vault-a", relPath: "dir/ok.md" },
                { kind: "vault", vaultId: "vault-a", relPath: "dir/ok.md" },
                { kind: "vault", vaultId: "vault-a", relPath: "../bad.md" },
              ],
              activeKey: "vault:vault-a:dir/ok.md",
            },
          ],
        },
      }),
    );
    const parsed = parseLyceumSessionByStorage(raw);
    expect(Object.hasOwn(parsed, "__proto__")).toBe(false);
    expect(Object.hasOwn(parsed, "constructor")).toBe(false);
    expect(Object.hasOwn(parsed, "prototype")).toBe(false);

    const draftsSession = parsed[LYCEUM_DRAFTS_STORAGE_KEY];
    expect(draftsSession).toBeDefined();
    expect(draftsSession?.panes.length).toBe(MAX_LYCEUM_SESSION_PANES);
    const totalDraftTabs = draftsSession?.panes.reduce((sum, p) => sum + p.tabs.length, 0) ?? 0;
    expect(totalDraftTabs).toBe(MAX_LYCEUM_SESSION_TABS);
    expect(draftsSession?.panes[0]?.activeKey).toBe("draft:3");
    // Missing activeKey falls back to first retained tab in pane
    expect(draftsSession?.panes[1]?.activeKey).toBe("draft:15");
    // Third pane hit total cap of 24 so tabs are empty and activeKey is null
    expect(draftsSession?.panes[2]?.tabs).toEqual([]);
    expect(draftsSession?.panes[2]?.activeKey).toBeNull();

    expect(parsed["vault-a"]?.panes[0]?.tabs).toEqual([
      { kind: "vault", vaultId: "vault-a", relPath: "dir/ok.md" },
    ]);
    expect(parsed["vault-a"]?.panes[0]?.activeKey).toBe("vault:vault-a:dir/ok.md");
  });

  test("validates library agent role IDs and calendarView in RoomUiState", () => {
    const valid = parseRoomUiState(
      JSON.stringify({
        libraryStudyCoachAgentId: 4,
        libraryResearchAgentId: 9,
        calendarView: "week",
      }),
    );
    expect(valid.libraryStudyCoachAgentId).toBe(4);
    expect(valid.libraryResearchAgentId).toBe(9);
    expect(valid.calendarView).toBe("week");

    const invalid = parseRoomUiState(
      JSON.stringify({
        libraryStudyCoachAgentId: 0,
        libraryResearchAgentId: -2,
        calendarView: "year",
      }),
    );
    expect(invalid.libraryStudyCoachAgentId).toBeNull();
    expect(invalid.libraryResearchAgentId).toBeNull();
    expect(invalid.calendarView).toBe("month");

    expect(
      parseRoomUiState(JSON.stringify({ libraryStudyCoachAgentId: 2.5 })).libraryStudyCoachAgentId,
    ).toBeNull();
    expect(
      parseRoomUiState(JSON.stringify({ calendarView: "day" })).calendarView,
    ).toBe("day");
  });
});
