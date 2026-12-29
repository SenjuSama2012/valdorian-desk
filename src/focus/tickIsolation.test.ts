import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const readSrc = (rel: string): string =>
  readFileSync(resolve(import.meta.dir, "..", "..", rel), "utf8");

describe("Slice 3 tick isolation & narrow read regression invariants", () => {
  test("ShellFrame subscribes only to control contexts and narrow RoomUi selectors", () => {
    const src = readSrc("src/Shell.tsx");
    expect(src).toContain("useMediaControls()");
    expect(src).toContain("useAudiobookControls()");
    expect(src).toContain("useFocusTimerControls()");
    expect(src).toContain("useRoomUiSelector(");
    expect(src).not.toContain("useMediaStatus()");
    expect(src).not.toContain("useAudiobookPlayer()");
    expect(src).not.toContain("useFocusTimer()");
    expect(src).not.toContain("useRoomUiState()");
  });

  test("Home isolates FocusTimer ticks inside HomeFocusTimerTile and uses narrow reads", () => {
    const src = readSrc("src/Home.tsx");
    const homeBody = src.slice(src.indexOf("export function Home("));
    expect(homeBody).not.toContain("useFocusTimer()");
    expect(homeBody).not.toContain("useRoomUiState()");
    expect(src).toContain("function HomeFocusTimerTile()");
    expect(src).toContain("desk.vaultScanReviewDates()");
    expect(src).toContain("desk.listDraftSummaries(");
    expect(src).toContain("loadAllBoardsAndCards(");
  });

  test("FocusRoom root uses useFocusTimerControls and isolates clock & goal leaves", () => {
    const src = readSrc("src/FocusRoom.tsx");
    const rootBody = src.slice(src.indexOf("export function FocusRoom("));
    expect(rootBody).toContain("useFocusTimerControls()");
    expect(rootBody).not.toContain("useFocusTimer()");
    expect(src).toContain("function FocusVigilClockDisplay(");
    expect(src).toContain("function FocusDailyGoalRing(");
    expect(src).toContain("loadAllBoardsAndCards(");
  });

  test("ReadingCarrel, AthenaeumHall, Reader, and AmbientAudioProvider avoid clock ticks", () => {
    const carrel = readSrc("src/library/ReadingCarrel.tsx");
    const carrelBody = carrel.slice(carrel.indexOf("export function ReadingCarrel("));
    expect(carrelBody).toContain("useAudiobookControls()");
    expect(carrelBody).not.toContain("useAudiobookPlayer()");
    expect(carrelBody).toContain("audiobook.getCurrentTime()");
    expect(carrel).toContain("function AudiobookScrubberBar(");
    expect(carrel).toContain("useAudiobookClock()");

    const hall = readSrc("src/library/AthenaeumHall.tsx");
    expect(hall).toContain("useAudiobookControls()");
    expect(hall).not.toContain("useAudiobookPlayer()");

    const reader = readSrc("src/Reader.tsx");
    expect(reader).toContain("useAudiobookControls()");
    expect(reader).not.toContain("useAudiobookPlayer()");
    expect(reader).not.toContain("useRoomUiState()");

    const ambient = readSrc("src/focus/ambientAudio.tsx");
    expect(ambient).toContain("useMediaControls()");
    expect(ambient).toContain("useAudiobookControls()");
    expect(ambient).toContain("subscribeMediaPlaying");
    expect(ambient).not.toContain("useMediaStatus()");
    expect(ambient).not.toContain("useAudiobookPlayer()");
  });

  test("AudiobookPlayerProvider uses MediaControls and flushes on lifecycle boundaries", () => {
    const src = readSrc("src/focus/audiobookPlayer.tsx");
    expect(src).toContain("useMediaControls()");
    expect(src).toContain("isMediaPlaying()");
    expect(src).not.toContain("useMediaStatus()");
    expect(src).toContain("export function useAudiobookControls()");
    expect(src).toContain("export function useAudiobookClock()");
    expect(src).toContain("{ flush: true }");
  });

  test("MediaStatusProvider splits controls/snapshot and keeps active_bus in a ref", () => {
    const src = readSrc("src/focus/mediaStatus.tsx");
    expect(src).toContain("activeBusRef");
    expect(src).toContain("subscribeMediaPlaying");
    expect(src).toContain("export function useMediaControls()");
    expect(src).toContain("export function useMediaSnapshot()");
    expect(src).toContain("useRoomUiSelector(");
    expect(src).not.toContain("useRoomUiState()");
  });

  test("useBoardsWorkspace uses getBoardSnapshot and Calendar uses listCalendarEventsRange", () => {
    expect(readSrc("src/boards/useBoardsWorkspace.ts")).toContain("desk.getBoardSnapshot(");
    expect(readSrc("src/Calendar.tsx")).toContain("desk.listCalendarEventsRange(");
    expect(readSrc("src/shell.css")).not.toContain(".room-stub");
  });

  test("invoke.ts skips streaming channels and logs slow non-unlogged IPCs", () => {
    const src = readSrc("src/desk/tauri/invoke.ts");
    expect(src).toContain('"log_slow_ipc"');
    expect(src).toContain("instanceof Channel");
    expect(src).toContain("SLOW_IPC_THRESHOLD_MS = 100");
    expect(src).toContain("shouldLogSlowIpc");
  });
});
