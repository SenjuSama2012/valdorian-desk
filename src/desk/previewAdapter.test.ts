import { describe, expect, test } from "bun:test";

import { parseWebviewCrashLoopPayload } from "./eventBus";
import { createDeskHost } from "./index";
import { createPreviewDeskClient } from "./previewAdapter";

describe("createPreviewDeskClient", () => {
  test("createDeskHost resolves preview DeskHost in non-DOM Bun test environment", async () => {
    const host = await createDeskHost();
    expect(host.isDesktop).toBe(false);
  });

  test("DeskHost auto-emits focus-changed on Focus line mutations, not saveFocusSitting, and emits auth/onboarding events", async () => {
    const host = createPreviewDeskClient();
    let focusCount = 0;
    let authCount = 0;
    let onboardingCount = 0;
    const unsubFocus = host.subscribe("focus-changed", () => {
      focusCount += 1;
    });
    const unsubAuth = host.subscribe("auth-updated", () => {
      authCount += 1;
    });
    const unsubOnboarding = host.subscribe("onboarding-updated", () => {
      onboardingCount += 1;
    });

    const line = await host.addFocusLine("Ship Wave 2");
    expect(focusCount).toBe(1);
    await host.setFocusLineDone(line.id, true);
    expect(focusCount).toBe(2);
    await host.saveFocusSitting("Debounced scratchpad typing");
    expect(focusCount).toBe(2);
    await host.setFocusPinnedCard(null);
    expect(focusCount).toBe(2);
    await host.deleteFocusLine(line.id);
    expect(focusCount).toBe(3);

    await host.authLogout();
    expect(authCount).toBe(1);
    await host.localLockUnlock("demo");
    expect(authCount).toBe(2);

    await host.onboardingReset();
    expect(onboardingCount).toBe(1);
    await host.onboardingComplete();
    expect(onboardingCount).toBe(2);

    // Reject unsafe URLs in researchBrowserOpen / calibreBrowserOpen / openExternalUrl
    expect(await host.openExternalUrl("javascript:alert(1)")).toBe(false);
    expect(await host.openExternalUrl("https://user:pass@example.com")).toBe(false);
    await expect(host.researchBrowserOpen("https://user:pass@example.com")).rejects.toThrow();
    await expect(host.calibreBrowserOpen("javascript:alert(1)")).rejects.toThrow();

    unsubFocus();
    unsubAuth();
    unsubOnboarding();
  });

  test("maintains isolated per-instance board, column, and card state", async () => {
    const a = createPreviewDeskClient();
    const b = createPreviewDeskClient();

    const board = await a.createBoard("Ops");
    expect((await a.listBoards()).length).toBe(2);
    expect((await b.listBoards()).length).toBe(1);

    const cols = await a.listColumns(board.id);
    expect(cols.length).toBe(3);

    const added = await a.addBoardCard(board.id, cols[0].id, "Deploy");
    expect(added.length).toBe(1);

    const renamed = await a.updateBoardCard(added[0].id, "  Deploy v2  ");
    expect(renamed[0].title).toBe("Deploy v2");
    await expect(a.updateBoardCard(added[0].id, "   ")).rejects.toThrow("A card needs a title.");

    const placed = await a.placeBoardCard(added[0].id, cols[1].id, 0, "frey");
    expect(placed[0].column_id).toBe(cols[1].id);
    expect(placed[0].assignee).toBe("frey");

    const prioritized = await a.setBoardCardPriority(added[0].id, 42);
    expect(prioritized[0].priority).toBe(42);

    expect((await a.archiveBoardCard(added[0].id)).length).toBe(0);
    expect((await a.listArchivedBoardCards(board.id)).length).toBe(1);
    expect((await a.restoreBoardCard(added[0].id)).length).toBe(1);
    await a.archiveBoardCard(added[0].id);
    expect((await a.deleteBoardCard(added[0].id)).length).toBe(0);
  });

  test("handles calendar, chat, reader, and writer flows", async () => {
    const client = createPreviewDeskClient();

    const events = await client.addCalendarEvent("2026-12-08", "task", "Standup", "09:00");
    expect(events.length).toBe(1);
    expect((await client.deleteCalendarEvent(events[0].id)).length).toBe(0);

    const thread = await client.createChatThread();
    expect((await client.listChatThreads()).some((item) => item.id === thread.id)).toBe(true);
    expect(await client.chatLines(thread.id)).toEqual([]);

    const books = await client.addBook("  Dune  ", "  Frank Herbert  ");
    expect(books[books.length - 1].title).toBe("Dune");
    const notes = await client.addBookNote(books[0].id, " Key idea ", " p. 12 ");
    expect(notes[0].content).toBe("Key idea");
    const highlights = await client.addBookHighlight(books[0].id, " Quote ", " Ch. 1 ");
    expect(highlights[0].text).toBe("Quote");

    const draft = await client.saveDraft(null, "  Release Notes  ", "Body");
    await client.pushDraftToBoard(draft.id, "week");
    const boardCards = await client.listBoardCards(1);
    expect(boardCards.some((c) => c.title === "Release Notes" && c.column_id === 2)).toBe(true);
  });

  test("rejects archived chat sends and reorders room seats", async () => {
    const client = createPreviewDeskClient();
    const thread = await client.createChatThread();
    await expect(client.sendChat(thread.id, "Hello")).rejects.toThrow(
      "This chat thread is read-only.",
    );
    expect(await client.chatLines(thread.id)).toEqual([]);
    expect((await client.listChatThreads()).some((item) => item.id === thread.id)).toBe(true);

    const room = await client.createRoom("Conclave", "");
    const agents = await client.listAgents();
    const diablo = agents.find((agent) => agent.name === "Diablo");
    const frey = agents.find((agent) => agent.name === "Frey");
    if (!diablo || !frey) {
      throw new Error("seeded agents missing");
    }
    await client.addRoomAgent(room.id, frey.id);
    await client.addRoomAgent(room.id, diablo.id);
    await client.reorderRoomAgents(room.id, [diablo.id, frey.id]);
    expect(await client.roomAgentIds(room.id)).toEqual([diablo.id, frey.id]);

    const spoken = await client.roomSay({
      roomId: room.id,
      content: "Status?",
      agentIds: null,
      fromAgentId: null,
      turnId: "reorder-turn",
      onEvent: () => {},
    });
    expect(spoken.messages.map((message) => message.speaker)).toEqual(["You", "Diablo", "Frey"]);
  });

  test("rejects desktop-only Diablo and updater methods with exact UX messages", async () => {
    const client = createPreviewDeskClient();
    await expect(client.confirmDiabloCard(1)).rejects.toThrow("Diablo answers in the Focus window.");
    await expect(client.replyDiabloCard(1, "hi")).rejects.toThrow("Diablo answers in the Focus window.");
    await expect(client.calendarAskDiablo([])).rejects.toThrow("Diablo answers in the Focus window.");
    await expect(client.hermesNewSession()).rejects.toThrow("Diablo answers in the Focus window.");
    await expect(client.checkForUpdate("http://localhost:3000")).rejects.toThrow(
      "Updates are only available in the desktop app.",
    );
    await expect(client.installUpdate("http://localhost:3000")).rejects.toThrow(
      "Updates are only available in the desktop app.",
    );
  });

  test("stores agents, scoped threads, and conclave turns in memory", async () => {
    const client = createPreviewDeskClient();
    await expect(
      client.addAgent("Scribe", "notes", "http://127.0.0.1:9/v1", "", "scribe"),
    ).rejects.toThrow("Endpoint must include port 8642.");

    const scribe = await client.addAgent(
      "Scribe",
      "notes",
      "http://127.0.0.1:8642/v1",
      "desk-model",
      "scribe",
    );
    expect(scribe.endpoint).toContain(":8642");
    const renamed = await client.updateAgent(
      scribe.id,
      "Scribe",
      "notes",
      "http://127.0.0.1:8642/p/scribe/v1",
      "desk-model",
      "scribe",
    );
    expect(renamed.profile).toBe("scribe");

    const thread = await client.openScopedThread("home", "global", scribe.id);
    const again = await client.openScopedThread("home", "global", scribe.id);
    expect(again.id).toBe(thread.id);
    const withSession = await client.setScopedSession(thread.id, "sess-home");
    expect(withSession.hermes_session_id).toBe("sess-home");
    const lines = await client.streamScopedTurn(thread.id, "Hello", "turn-1", () => {});
    expect(lines.map((line) => line.role)).toEqual(["user", "assistant"]);
    expect(lines[1]?.content).toBe("Preview reply.");

    await client.cancelAgentTurn("turn-stop");
    const stopped = await client.streamScopedTurn(thread.id, "Wait", "turn-stop", () => {});
    const lastStopped = stopped[stopped.length - 1];
    expect(lastStopped?.content).toBe("Preview reply.");
    expect(lastStopped?.stopped).toBe(true);

    const room = await client.createRoom("War Room", "Planning");
    const agents = await client.listAgents();
    const diablo = agents.find((agent) => agent.name === "Diablo");
    const frey = agents.find((agent) => agent.name === "Frey");
    if (!diablo || !frey) {
      throw new Error("seeded agents missing");
    }
    await client.addRoomAgent(room.id, frey.id);
    await client.addRoomAgent(room.id, diablo.id);
    const spoken = await client.roomSay({
      roomId: room.id,
      content: "Status?",
      agentIds: null,
      fromAgentId: null,
      turnId: "room-1",
      onEvent: () => {},
    });
    expect(spoken.messages.map((message) => message.speaker)).toEqual(["You", "Frey", "Diablo"]);

    let second: Promise<unknown> | undefined;
    const held = client.roomSay({
      roomId: room.id,
      content: "Again",
      agentIds: [diablo.id],
      fromAgentId: null,
      turnId: "room-2",
      onEvent: () => {
        if (!second) {
          second = client.roomSay({
            roomId: room.id,
            content: "Overlap",
            agentIds: null,
            fromAgentId: null,
            turnId: "room-3",
            onEvent: () => {},
          });
        }
      },
    });
    await held;
    await expect(second).rejects.toThrow("A chain is already running in this room.");

    const resumed = await client.roomSay({
      roomId: room.id,
      content: "",
      agentIds: null,
      fromAgentId: diablo.id,
      turnId: "room-4",
      onEvent: () => {},
    });
    const userLines = resumed.messages.filter((message) => message.role === "user");
    expect(userLines.length).toBe(2);
    expect(resumed.messages[resumed.messages.length - 1]?.speaker).toBe("Diablo");

    const board = (await client.listBoards())[0];
    const column = (await client.listColumns(board.id))[0];
    if (!board || !column) {
      throw new Error("preview board missing");
    }
    const added = await client.addBoardCard(board.id, column.id, "Taxes");
    await client.setBoardCardDiabloMark(added[0].id, true);
    const queued = await client.listQueuedDiabloCards();
    expect(queued.some((card) => card.id === added[0].id)).toBe(true);
  });

  test("calendar talk stays free of an automatic day divider when midnight reset is off", async () => {
    const client = createPreviewDeskClient();
    const diablo = (await client.listAgents()).find((agent) => agent.name === "Diablo");
    if (!diablo) {
      throw new Error("Diablo missing");
    }
    const thread = await client.openScopedThread("calendar", "global", diablo.id);
    const lines = await client.streamScopedTurn(thread.id, "Hello", "turn-cal", () => {});
    expect(lines.map((line) => line.role)).toEqual(["user", "assistant"]);
    const settled = await client.settleTalkMidnight(thread.id, false, -21_600);
    expect(settled.some((line) => line.role === "system")).toBe(false);
    const saved = await client.scopedThread(thread.id);
    expect(saved.hermes_session_id).toBeNull();
  });

  test("Phase 13 preview parity: compat mode, zoom, audio devices, dictation, focus reorder, calendar duration, and crash-loop payload", async () => {
    const client = createPreviewDeskClient();

    expect(await client.getLinuxGraphicsMode()).toEqual({
      mode: "auto",
      effective_mode: "wayland",
      hybrid_gpu_detected: false,
      env_override: null,
      restart_required: false,
      is_linux: false,
    });
    expect(await client.setLinuxGraphicsMode("x11")).toEqual({
      mode: "x11",
      effective_mode: "wayland",
      hybrid_gpu_detected: false,
      env_override: null,
      restart_required: false,
      is_linux: false,
    });
    expect((await client.getLinuxGraphicsMode()).mode).toBe("x11");
    expect((await client.setLinuxGraphicsMode("auto")).mode).toBe("auto");
    await client.restartDeskApp();

    expect(await client.setAppZoom(0.5)).toBe(0.8);
    expect(await client.setAppZoom(1.25)).toBe(1.25);
    expect(await client.setAppZoom(2.5)).toBe(1.5);
    await expect(client.setAppZoom(Number.NaN)).rejects.toThrow();

    expect(await client.listAudioDevices()).toEqual({ supported: false, devices: [] });
    expect(await client.mediaVolumeGet("@DEFAULT_AUDIO_SINK@")).toEqual({
      supported: false,
      volume: 0,
      muted: false,
    });
    expect(await client.mediaVolumeSet(0.5, "42")).toEqual({
      supported: false,
      volume: 0,
      muted: false,
    });
    expect(await client.mediaVolumeToggleMute("42")).toEqual({
      supported: false,
      volume: 0,
      muted: false,
    });

    expect(await client.detectDictationCompanion()).toEqual({
      detected_tool: null,
      candidates_checked: ["superwhisper", "voxtype"],
    });

    let focusEvents = 0;
    const unsub = client.subscribe("focus-changed", () => {
      focusEvents += 1;
    });
    const l1 = await client.addFocusLine("First");
    const l2 = await client.addFocusLine("Second");
    const l3 = await client.addFocusLine("Third");
    const beforeReorderEvents = focusEvents;
    const reordered = await client.reorderFocusLines([l1.id, l3.id, l2.id]);
    expect(reordered.map((line) => line.id)).toEqual([l1.id, l3.id, l2.id]);
    expect(focusEvents).toBe(beforeReorderEvents + 1);
    await expect(client.reorderFocusLines([l1.id, l1.id])).rejects.toThrow();
    unsub();

    const addedEvents = await client.addCalendarEvent("2026-12-12", "task", "Deep work", "09:00", 90);
    expect(addedEvents[0]?.duration_minutes).toBe(90);
    const updatedEvents = await client.updateCalendarEvent(
      addedEvents[0]?.id ?? 1,
      "Deep work extended",
      "09:00",
      120,
    );
    expect(updatedEvents[0]?.duration_minutes).toBe(120);
    await expect(
      client.addCalendarEvent("2026-12-12", "task", "Too long", "09:00", 1441),
    ).rejects.toThrow();

    expect(parseWebviewCrashLoopPayload({ slot: "lyceum-research" })).toEqual({
      slot: "lyceum-research",
    });
    expect(parseWebviewCrashLoopPayload({ slot: "   " })).toBeNull();
    expect(parseWebviewCrashLoopPayload(null)).toBeNull();
  });
});
