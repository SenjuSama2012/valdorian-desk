import { describe, expect, test } from "bun:test";
import {
  buildSeriesGroups,
  compileSeriesManuscript,
  upsertYamlScalarInFrontmatter,
} from "./seriesModel";

describe("Series Manifest model", () => {
  test("groups drafts by YAML series and #series/<slug> tags, orders by series_order, and compiles manuscript", () => {
    const groups = buildSeriesGroups(
      [
        {
          id: 1,
          title: "Part Two",
          body: "---\nseries: field-notes\nseries_order: 2\n---\nSecond body.",
          folder: "",
          tags: [],
          updated_at: "2026-12-28T00:00:00Z",
        },
        {
          id: 2,
          title: "Part One",
          body: "---\nseries_order: 1\n---\nFirst body.",
          folder: "",
          tags: ["#series/field-notes"],
          updated_at: "2026-12-28T00:00:00Z",
        },
      ],
      {},
      { "draft:1": 500, "draft:2": 500 },
    );
    expect(groups).toHaveLength(1);
    const group = groups[0];
    if (!group) throw new Error("Expected series group");
    expect(group.slug).toBe("field-notes");
    expect(group.members.map((m) => m.title)).toEqual(["Part One", "Part Two"]);
    expect(group.totalGoalWords).toBe(1000);
    const compiled = compileSeriesManuscript(group);
    expect(compiled.body).toContain("## Part One");
    expect(compiled.body).toContain("---");
    expect(compiled.body).toContain("## Part Two");
  });

  test("upsertYamlScalarInFrontmatter updates existing scalar or inserts into block cleanly", () => {
    expect(upsertYamlScalarInFrontmatter("---\nseries: x\nseries_order: 1\n---", "series_order", "3")).toBe(
      "---\nseries: x\nseries_order: 3\n---",
    );
    expect(upsertYamlScalarInFrontmatter("---\nseries: x\n---", "series_order", "2")).toBe(
      "---\nseries: x\nseries_order: 2\n---",
    );
  });
});
