import { describe, expect, it } from "bun:test";
import {
  PLAIN_CARD_PLACEHOLDER,
  appendCardTemplate,
  applyCardTemplateSwitch,
  cardTemplatePlaceholder,
  cardTemplates,
  isUntouchedCardTemplate,
} from "./BoardKeys";

describe("BoardKeys card template hygiene", () => {
  it("keeps Bug and Feature templates compact with at most 1 blank line between sections", () => {
    for (const tpl of cardTemplates) {
      expect(tpl.description.includes("\n\n\n")).toBe(false);
    }
  });

  it("detects untouched templates and never clobbers user-typed text on switch", () => {
    const bug = cardTemplates.find((t) => t.id === "bug");
    const feature = cardTemplates.find((t) => t.id === "feature");
    expect(bug).toBeDefined();
    expect(feature).toBeDefined();

    expect(isUntouchedCardTemplate("")).toBe(true);
    expect(isUntouchedCardTemplate("   \n  ")).toBe(true);
    expect(isUntouchedCardTemplate(bug?.description ?? "")).toBe(true);
    expect(isUntouchedCardTemplate("My dictated notes about a race condition")).toBe(false);

    // Swapping while untouched updates the starter template
    const toBug = applyCardTemplateSwitch("", "bug");
    expect(toBug).toBe(bug?.description ?? "");
    const toFeature = applyCardTemplateSwitch(toBug, "feature");
    expect(toFeature).toBe(feature?.description ?? "");
    const toPlain = applyCardTemplateSwitch(toFeature, "");
    expect(toPlain).toBe("");

    // Switching after user edits preserves user text verbatim
    const userText = "Custom notes typed by the user";
    expect(applyCardTemplateSwitch(userText, "bug")).toBe(userText);
    expect(applyCardTemplateSwitch(userText, "feature")).toBe(userText);
    expect(applyCardTemplateSwitch(userText, "")).toBe(userText);
  });

  it("provides per-type placeholder ghost text and safe manual template append", () => {
    expect(cardTemplatePlaceholder("")).toBe(PLAIN_CARD_PLACEHOLDER);
    expect(cardTemplatePlaceholder("bug")).toContain("Steps");
    expect(cardTemplatePlaceholder("feature")).toContain("What it should do");

    const appended = appendCardTemplate("User notes", "bug");
    expect(appended.startsWith("User notes\n\nSteps:")).toBe(true);
  });
});
