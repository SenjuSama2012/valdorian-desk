import { describe, expect, test } from "bun:test";
import {
  canonicalTargetKey,
  formatTargetKey,
  parseTargetKey,
} from "../conclave/turnRegistryReducer";
import { parseVoxBellPayload } from "./eventBus";
import { createPreviewDeskClient } from "./previewAdapter";
import type { AgentStreamPayload, BookAdlerState } from "./types";

function makeAdlerBookWithAudio(): BookAdlerState {
  return {
    pinned: false,
    description: "",
    coverDataUrl: "",
    adlerLevel: "inspectional",
    genre: "general",
    pyramidTier: "one-read",
    lastLocation: "",
    progressPercent: 0,
    xray: { classification: "", wholeSummary: "", skeletonOutline: "" },
    fourQuestions: {
      q1Whole: "",
      q2Detail: "",
      q3Truth: "",
      q4Significance: "",
      understoodClaimed: false,
      verdict: "",
      criteria: [],
    },
    terms: [],
    arguments: [],
    returnPins: [],
    sittings: [],
    markMetas: {},
    audiobook: {
      sourceKind: "file",
      sourcePath: "/tmp/book.m4b",
      tracks: [{ index: 0, title: "Part 1", relName: "book.m4b", sizeBytes: 1024 }],
      trackIndex: 0,
      positionSeconds: 42,
      playbackRate: 1,
      audioBookmarks: [],
    },
  };
}

describe("Phase 11 DeskHost parity & TurnRegistry council keys", () => {
  test("parseTargetKey / formatTargetKey / canonicalTargetKey support council targets", () => {
    const parsed = parseTargetKey("council:sess_01-abc:7");
    expect(parsed).toEqual({ kind: "council", sessionId: "sess_01-abc", id: 7 });
    expect(formatTargetKey({ kind: "council", sessionId: "sess_01-abc", id: 7 })).toBe(
      "council:sess_01-abc:7",
    );
    expect(canonicalTargetKey("council:sess_01-abc:7")).toBe("council:sess_01-abc:7");
    expect(parseTargetKey("council:bad/slash:7")).toBeNull();
    expect(parseTargetKey("council::7")).toBeNull();
    expect(parseTargetKey("council:ok:0")).toBeNull();
  });

  test("parseVoxBellPayload validates fields", () => {
    expect(
      parseVoxBellPayload({
        id: "vb-1",
        category: "mcp",
        severity: "info",
        title: "MCP ran add_board_card",
        detail: "Added card",
        jumpRoute: "/boards?card=4",
        createdAt: "2026-12-11T00:00:00Z",
      }),
    ).toEqual({
      id: "vb-1",
      category: "mcp",
      severity: "info",
      title: "MCP ran add_board_card",
      detail: "Added card",
      jumpRoute: "/boards?card=4",
      createdAt: "2026-12-11T00:00:00Z",
    });
    expect(parseVoxBellPayload({ id: "", category: "mcp" })).toBeNull();
    expect(parseVoxBellPayload({ id: "x", category: "unknown" })).toBeNull();
  });

  test("previewAdapter implements deterministic FSRS-lite mastery lifecycle", async () => {
    const desk = createPreviewDeskClient();
    const created = await desk.upsertMasteryItem({
      title: "FSRS Stability",
      prompt: "What happens on Good review #1?",
      referenceAnswer: "Stability becomes 2.0",
      sourceRef: "card:#42",
      rung: 1,
    });
    expect(created.rung).toBe(1);
    expect(created.stability).toBe(1.0);

    const now = "2026-12-11T12:00:00.000Z";
    const due = await desk.listDueMasteryItems("2099-01-01T00:00:00.000Z");
    expect(due.some((item) => item.id === created.id)).toBe(true);

    const reviewed = await desk.recordMasteryReview(created.id, 3, true, now);
    expect(reviewed.reps).toBe(1);
    expect(reviewed.stability).toBe(2.0);
    expect(reviewed.difficulty).toBeCloseTo(4.9, 5);
    expect(reviewed.rung).toBe(2);
    expect(reviewed.dueAt).toBe("2026-12-13T12:00:00.000Z");

    const updatedMeta = await desk.upsertMasteryItem({
      id: created.id,
      title: "FSRS Stability Updated",
      prompt: created.prompt,
      rung: reviewed.rung,
    });
    expect(updatedMeta.reps).toBe(1);
    expect(updatedMeta.stability).toBe(2.0);

    await desk.deleteMasteryItem(created.id);
    expect(await desk.listMasteryItems()).toHaveLength(0);
  });

  test("previewAdapter implements MCP trust policy, telemetry, council stream, and audio bookmarks/undo", async () => {
    const desk = createPreviewDeskClient();
    const policy0 = await desk.mcpTrustGetPolicy();
    expect(policy0.globalTier).toBe("standard");

    const policy1 = await desk.mcpTrustSetGlobalTier("boards_calendar_write");
    expect(policy1.globalTier).toBe("boards_calendar_write");

    const agents = await desk.listAgents();
    const firstAgent = agents[0];
    expect(firstAgent).toBeDefined();
    if (firstAgent) {
      const createdTok = await desk.mcpTrustCreateAgentToken(firstAgent.id, "read_only");
      expect(createdTok.token.length).toBeGreaterThan(8);
      expect(await desk.mcpTrustRevokeAgentToken(firstAgent.id)).toBe(true);

      const events: AgentStreamPayload[] = [];
      await desk.streamCouncilTurn(
        "turn-1",
        "council_01",
        firstAgent.id,
        "Skeptic",
        "Critique this",
        (ev) => events.push(ev),
      );
      expect(events.some((ev) => ev.kind === "delta")).toBe(true);
      expect(events.some((ev) => ev.kind === "done")).toBe(true);
    }

    const telemetry = await desk.agentTelemetrySummary();
    expect(Array.isArray(telemetry)).toBe(true);

    await desk.libraryAdlerSaveBook(7, makeAdlerBookWithAudio());
    const withBookmark = await desk.libraryAudiobookAddBookmark(7, 0, 95, "Key quote");
    const bmId = withBookmark.audiobook?.audioBookmarks?.[0]?.id ?? "";
    expect(bmId.length).toBeGreaterThan(0);

    const afterDelete = await desk.libraryAudiobookDeleteBookmark(7, bmId);
    expect(afterDelete.audiobook?.audioBookmarks ?? []).toHaveLength(0);

    const detached = await desk.libraryDetachAudiobook(7);
    expect(detached.book.audiobook).toBeNull();
    expect(detached.undoToken.length).toBeGreaterThan(0);

    const restored = await desk.libraryUndoDetachAudiobook(detached.undoToken);
    expect(restored.audiobook?.sourcePath).toBe("/tmp/book.m4b");
  });

  test("previewAdapter mirrors update channel is_prerelease and Calibre clear-all validation", async () => {
    const desk = createPreviewDeskClient();
    const stableStatus = await desk.updateStatus();
    expect(stableStatus.channel).toBe("stable");
    expect(stableStatus.is_prerelease).toBe(false);

    const nightlyStatus = await desk.setUpdateChannel("nightly");
    expect(nightlyStatus.channel).toBe("nightly");
    expect(nightlyStatus.is_prerelease).toBe(true);
    expect((await desk.updateStatus()).is_prerelease).toBe(true);

    const backToStable = await desk.setUpdateChannel("stable");
    expect(backToStable.is_prerelease).toBe(false);

    // Valid save trims URLs
    const saved = await desk.libraryCalibreSaveConfig(
      "  https://books.example.com  ",
      " http://192.0.2.10:8083 ",
      "primary",
    );
    expect(saved).toEqual({
      primaryUrl: "https://books.example.com",
      lanUrl: "http://192.0.2.10:8083",
      activeEndpoint: "primary",
    });

    // Rejects half-empty active endpoints
    await expect(
      desk.libraryCalibreSaveConfig("https://books.example.com", "  ", "lan"),
    ).rejects.toThrow();
    await expect(
      desk.libraryCalibreSaveConfig("", "http://192.0.2.10:8083", "primary"),
    ).rejects.toThrow();

    // Rejects unsafe URLs
    await expect(
      desk.libraryCalibreSaveConfig("javascript:alert(1)", "", "primary"),
    ).rejects.toThrow();

    // Allows clearing both URLs
    const cleared = await desk.libraryCalibreSaveConfig("", "  ", "primary");
    expect(cleared).toEqual({
      primaryUrl: "",
      lanUrl: "",
      activeEndpoint: "primary",
    });
  });
});
