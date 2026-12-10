import { describe, expect, it } from "bun:test";
import {
  BUILT_IN_BOARD_TEMPLATES,
  MAX_TEMPLATE_COLUMNS,
  validateCustomTemplateDraft,
} from "./boardTemplates";

describe("boardTemplates", () => {
  it("ships all 8 built-in presets with unique ids and valid column lists", () => {
    expect(BUILT_IN_BOARD_TEMPLATES.length).toBe(8);
    const ids = new Set(BUILT_IN_BOARD_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(8);
    expect(BUILT_IN_BOARD_TEMPLATES.find((t) => t.id === "default")?.columns).toEqual([
      "Today",
      "Week",
      "Routines",
    ]);
    expect(BUILT_IN_BOARD_TEMPLATES.find((t) => t.id === "blank")?.columns).toEqual([]);
    for (const preset of BUILT_IN_BOARD_TEMPLATES) {
      const check = validateCustomTemplateDraft(preset.name, preset.columns);
      expect(check.ok).toBe(true);
    }
  });

  it("validates custom template drafts strictly", () => {
    expect(validateCustomTemplateDraft("   ", ["Todo"]).ok).toBe(false);
    expect(validateCustomTemplateDraft("Bad", ["  "]).ok).toBe(false);
    expect(validateCustomTemplateDraft("Dup", ["Todo", "todo"]).ok).toBe(false);
    const tooMany = Array.from({ length: MAX_TEMPLATE_COLUMNS + 1 }, (_, i) => `Col ${i}`);
    expect(validateCustomTemplateDraft("Huge", tooMany).ok).toBe(false);

    const ok = validateCustomTemplateDraft("  Ops  ", [" Inbox ", "Done"]);
    expect(ok).toEqual({ ok: true, name: "Ops", columns: ["Inbox", "Done"] });
  });
});
