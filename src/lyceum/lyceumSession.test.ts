import { describe, expect, test } from "bun:test";
import { createPreviewDeskClient } from "@/desk/previewAdapter";
import { LYCEUM_DRAFTS_STORAGE_KEY, type LyceumStorageSession } from "@/desk/roomUiState";
import {
  createLyceumWorkspace,
  draftToBuffer,
  lyceumStorageKeyForVault,
  serializeLyceumPanesSession,
} from "./lyceumWorkspace";

describe("lyceumWorkspace tab & split persistence", () => {
  test("serializes panes with valid refs and enforces 3-pane and 24-tab caps", () => {
    const buffers: Record<string, ReturnType<typeof draftToBuffer>> = {};
    for (let i = 1; i <= 30; i += 1) {
      const buf = draftToBuffer({
        id: i,
        title: `Draft ${i}`,
        body: "",
        folder: "",
        tags: [],
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      });
      buffers[buf.key] = buf;
    }

    const session = serializeLyceumPanesSession(
      [
        {
          id: "pane-1",
          tabs: Array.from({ length: 15 }, (_, i) => `draft:${i + 1}`),
          activeKey: "draft:5",
          mode: "live",
          focusDim: false,
        },
        {
          id: "pane-2",
          tabs: Array.from({ length: 12 }, (_, i) => `draft:${i + 16}`),
          activeKey: "draft:999",
          mode: "live",
          focusDim: false,
        },
        {
          id: "pane-3",
          tabs: ["draft:29"],
          activeKey: "draft:29",
          mode: "live",
          focusDim: false,
        },
        {
          id: "pane-4",
          tabs: ["draft:30"],
          activeKey: "draft:30",
          mode: "live",
          focusDim: false,
        },
      ],
      buffers,
    );

    expect(session.panes.length).toBe(3);
    const totalTabs = session.panes.reduce((sum, p) => sum + p.tabs.length, 0);
    expect(totalTabs).toBe(24);
    expect(session.panes[0]?.activeKey).toBe("draft:5");
    expect(session.panes[1]?.activeKey).toBe("draft:16");
    expect(session.panes[2]?.tabs).toEqual([]);
    expect(session.panes[2]?.activeKey).toBeNull();
    expect(lyceumStorageKeyForVault("desk")).toBe(LYCEUM_DRAFTS_STORAGE_KEY);
    expect(lyceumStorageKeyForVault("vault-1")).toBe("vault-1");
  });

  test("restores surviving draft tabs across mount and silently drops deleted notes", async () => {
    const desk = createPreviewDeskClient();
    const d1 = await desk.saveDraftMeta(null, "One", "alpha", "", []);
    const d2 = await desk.saveDraftMeta(null, "Two", "beta", "", []);

    const savedSessions: Record<string, LyceumStorageSession> = {
      [LYCEUM_DRAFTS_STORAGE_KEY]: {
        panes: [
          {
            tabs: [
              { kind: "draft", draftId: d1.id },
              { kind: "draft", draftId: 999999 },
            ],
            activeKey: `draft:${d1.id}`,
          },
          {
            tabs: [{ kind: "draft", draftId: d2.id }],
            activeKey: `draft:${d2.id}`,
          },
        ],
      },
    };

    const recorded: Array<{ storageKey: string; session: LyceumStorageSession }> = [];
    const ws = createLyceumWorkspace({
      host: desk,
      initialActiveVaultId: "desk",
      initialSessions: savedSessions,
      onSessionChange: (storageKey, session) => recorded.push({ storageKey, session }),
    });

    await ws.loadInitial();
    const state = ws.getState();

    expect(state.panes.length).toBe(2);
    expect(state.panes[0]?.tabs).toEqual([`draft:${d1.id}`]);
    expect(state.panes[0]?.activeKey).toBe(`draft:${d1.id}`);
    expect(state.panes[1]?.tabs).toEqual([`draft:${d2.id}`]);
    expect(state.panes[1]?.activeKey).toBe(`draft:${d2.id}`);
    expect(recorded.length).toBeGreaterThanOrEqual(1);
    expect(recorded[recorded.length - 1]?.storageKey).toBe(LYCEUM_DRAFTS_STORAGE_KEY);
  });
});
