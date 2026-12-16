import { describe, expect, test } from "bun:test";
import { deskRooms, roomByPath, roomNavTooltip } from "./rooms";

describe("deskRooms descriptions & roomNavTooltip", () => {
  test("every room in deskRooms has a non-empty plain-language description", () => {
    expect(deskRooms.length).toBe(9);
    for (const room of deskRooms) {
      expect(room.description.trim().length).toBeGreaterThan(10);
    }
  });

  test("returns plain name and description when no faction coat renames the room", () => {
    const boards = roomByPath("/boards");
    expect(roomNavTooltip(boards, boards.name)).toBe(
      `${boards.name} — ${boards.description}`,
    );
  });

  test("includes parenthesized plain room name when a faction coat renames the room", () => {
    const boards = roomByPath("/boards");
    expect(roomNavTooltip(boards, "Tacticae")).toBe(
      `Tacticae (Boards) — ${boards.description}`,
    );
  });

  test("formats footer rooms (Themes and Settings) with their descriptions", () => {
    const themes = roomByPath("/themes");
    const settings = roomByPath("/settings");
    expect(roomNavTooltip(themes, themes.name)).toBe(
      `${themes.name} — ${themes.description}`,
    );
    expect(roomNavTooltip(settings, settings.name)).toBe(
      `${settings.name} — ${settings.description}`,
    );
  });
});
