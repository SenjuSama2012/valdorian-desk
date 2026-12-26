import { describe, expect, test } from "bun:test";
import type { AgentSummary, MasteryItem } from "@/desk";
import {
  buildRungChallengePrompt,
  formatOfflineRungPrompt,
  resolveMasteryAgent,
  shouldAdvanceRungOnRate,
} from "./masteryModel";

const SAMPLE_AGENTS: readonly AgentSummary[] = [
  {
    id: 1,
    name: "Raphael",
    role: "Coach",
    endpoint: null,
    port: null,
    model: "local",
    profile: null,
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: 0,
  },
  {
    id: 2,
    name: "Luminous",
    role: "Research",
    endpoint: null,
    port: null,
    model: "local",
    profile: null,
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: 1,
  },
];

const SAMPLE_ITEM: MasteryItem = {
  id: 42,
  title: "Feynman Technique",
  prompt: "Explain entropy simply.",
  referenceAnswer: "Measure of microstates.",
  sourceRef: "book:7",
  rung: 3,
  stability: 1,
  difficulty: 5,
  reps: 2,
  lapses: 0,
  dueAt: "2026-12-26T00:00:00Z",
  lastReviewedAt: null,
  createdAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
};

describe("masteryModel", () => {
  test("resolveMasteryAgent selects matching agent id or falls back to first agent", () => {
    expect(resolveMasteryAgent(SAMPLE_AGENTS, 2)?.name).toBe("Luminous");
    expect(resolveMasteryAgent(SAMPLE_AGENTS, 999)?.name).toBe("Raphael");
    expect(resolveMasteryAgent(SAMPLE_AGENTS, null)?.name).toBe("Raphael");
    expect(resolveMasteryAgent([], 1)).toBeNull();
  });

  test("formatOfflineRungPrompt returns mode-specific prompt", () => {
    expect(formatOfflineRungPrompt(SAMPLE_ITEM)).toContain("Apply");
    expect(formatOfflineRungPrompt({ ...SAMPLE_ITEM, rung: 4 })).toContain("counterargument");
  });

  test("buildRungChallengePrompt fences untrusted mastery_item content", () => {
    const built = buildRungChallengePrompt(SAMPLE_ITEM);
    expect(built.mode).toBe("Transfer");
    expect(built.prompt).toContain("<mastery_item>");
    expect(built.prompt).toContain("Feynman Technique");
    const defend = buildRungChallengePrompt({ ...SAMPLE_ITEM, rung: 4 });
    expect(defend.mode).toBe("Defend");
    expect(defend.prompt).toContain("adversarial objection");
  });

  test("shouldAdvanceRungOnRate advances only on Good/Easy below rung 4 when opted in", () => {
    expect(shouldAdvanceRungOnRate(true, 3, 2)).toBe(true);
    expect(shouldAdvanceRungOnRate(true, 4, 3)).toBe(true);
    expect(shouldAdvanceRungOnRate(true, 2, 2)).toBe(false);
    expect(shouldAdvanceRungOnRate(true, 4, 4)).toBe(false);
    expect(shouldAdvanceRungOnRate(false, 4, 1)).toBe(false);
  });
});
