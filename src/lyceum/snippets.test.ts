import { describe, expect, test } from "bun:test";
import {
  expandTemplateTokens,
  isReservedSnippetTrigger,
  isValidSnippetTrigger,
  mergeSlashMenuItems,
} from "./snippets";

describe("Shared single-pass template expander & snippets", () => {
  test("expands tokens cleanly without JS $&/$$ replacement quirks and tracks first {{cursor}}", () => {
    const res = expandTemplateTokens(
      "Title: {{title}} | Date: {{date}} | Time: {{time}} | Review: {{reviewDate}} | {{cursor}}mid{{cursor}}",
      {
        title: "Cost is $& and $$100",
        date: "2026-12-28",
        time: "14:05",
        reviewDate: "2027-01-04",
      },
    );
    expect(res.text).toBe(
      "Title: Cost is $& and $$100 | Date: 2026-12-28 | Time: 14:05 | Review: 2027-01-04 | mid",
    );
    expect(res.cursorOffset).toBe(res.text.length - 3);
  });

  test("falls back to Untitled when title is blank and lets builtins beat colliding synced snippets", () => {
    const res = expandTemplateTokens("# {{title}}", {
      title: "   ",
      date: "2026-12-28",
      time: "09:00",
    });
    expect(res.text).toBe("# Untitled");
    expect(isValidSnippetTrigger("news-intro-2")).toBe(true);
    expect(isValidSnippetTrigger("Bad Trigger")).toBe(false);
    expect(isReservedSnippetTrigger("callout")).toBe(true);

    const merged = mergeSlashMenuItems(
      [{ id: "callout", label: "Callout", snippet: "> [!NOTE]\n" }],
      [
        {
          id: 1,
          trigger: "callout",
          label: "Synced collision",
          body: "nope",
          created_at: "",
          updated_at: "",
        },
        {
          id: 2,
          trigger: "intro",
          label: "My Intro",
          body: "Hello {{cursor}}",
          created_at: "",
          updated_at: "",
        },
      ],
    );
    expect(merged.map((m) => m.trigger)).toEqual(["callout", "intro"]);
  });
});
