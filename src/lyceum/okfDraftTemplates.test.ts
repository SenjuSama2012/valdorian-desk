import { describe, expect, test } from "bun:test";
import type { OkfHoldingPacket } from "@/desk";
import { formatOkfHoldingDraft } from "./okfDraftTemplates";

const SAMPLE_PACKET: OkfHoldingPacket = {
  rel_path: "holdings/test-principle.md",
  title: "Single-Writer Discipline",
  standing: "Pressed",
  is_principle: true,
  status: "active",
  holding_body_excerpt: "Every durable store should funnel mutations through a single explicit writer.",
  breaker: "Concurrent multi-writer throughput exceeds single-writer latency budget.",
  foundation: "Measured lock contention and simpler recovery semantics.",
  end_vs_instrument: "Correctness is the end; single-writer is the instrument.",
  cost_who_pays: "Write-heavy importers pay queueing latency.",
  impartial_spectator_note: "Verify backups restore cleanly under load.",
  scope_qualifier: "Local-first desktop databases.",
  primary_locator: "ADR 0015",
  revisit_trigger: "Write queue waits exceed 250ms p99.",
  tensions: ["Parallel ingest vs. determinism"],
  raw_excerpts: [
    {
      rel_path: "raw/abc-notes.md",
      title: "Benchmark Log",
      origin_uri: "https://example.org/bench",
      excerpt: "WAL read-write split reduced stall frequency dramatically.",
    },
  ],
  truncated: false,
};

describe("formatOkfHoldingDraft", () => {
  test("formats Essay draft with principle standing, tradeoffs, counter-case, and fp wikilink", () => {
    const out = formatOkfHoldingDraft("essay", "fp_vault", SAMPLE_PACKET);
    expect(out.title).toBe("Single-Writer Discipline");
    expect(out.body).toContain("## Thesis");
    expect(out.body).toContain("## Foundation & First Principles");
    expect(out.body).toContain("## Tradeoffs & Scope");
    expect(out.body).toContain("## Counter-Case & Limits");
    expect(out.body).toContain("[[fp:fp_vault:holdings/test-principle.md]]");
    expect(out.body).toContain("https://example.org/bench");
    expect(out.body).not.toContain("<script>");
  });

  test("formats Substack Note and X Thread cleanly", () => {
    const note = formatOkfHoldingDraft("substack_note", "fp_vault", SAMPLE_PACKET);
    expect(note.title).toBe("Note: Single-Writer Discipline");
    expect(note.body).toContain("Why it holds:");
    expect(note.body).toContain("[[fp:fp_vault:holdings/test-principle.md]]");

    const thread = formatOkfHoldingDraft("x_thread", "fp_vault", SAMPLE_PACKET);
    expect(thread.title).toBe("Thread: Single-Writer Discipline");
    expect(thread.body).toContain("### 1/");
    expect(thread.body).toContain("Standing: Principle");
  });
});
