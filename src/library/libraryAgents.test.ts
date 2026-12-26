import { describe, expect, test } from "bun:test";
import type { AgentSummary } from "@/desk";
import { libraryAgentRoleLabel, resolveLibraryAgents } from "./libraryAgents";

function makeAgent(id: number, name: string): AgentSummary {
  return {
    id,
    name,
    role: "assistant",
    endpoint: "http://127.0.0.1:8642",
    port: 8642,
    model: "test-model",
    profile: null,
    env_path: null,
    last_active: null,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: id,
  };
}

describe("resolveLibraryAgents", () => {
  test("returns nulls when roster is empty", () => {
    const resolved = resolveLibraryAgents([], {
      libraryStudyCoachAgentId: 1,
      libraryResearchAgentId: 2,
    });
    expect(resolved).toEqual({ studyCoach: null, research: null });
    expect(libraryAgentRoleLabel("study_coach", resolved)).toBe("Study Coach");
    expect(libraryAgentRoleLabel("research", resolved)).toBe("Research Assistant");
  });

  test("prefers saved IDs when present in roster", () => {
    const agents = [
      makeAgent(1, "Alpha"),
      makeAgent(2, "Raphael"),
      makeAgent(3, "Luminous"),
      makeAgent(4, "Mentor"),
    ];
    const resolved = resolveLibraryAgents(agents, {
      libraryStudyCoachAgentId: 4,
      libraryResearchAgentId: 1,
    });
    expect(resolved.studyCoach?.id).toBe(4);
    expect(resolved.research?.id).toBe(1);
    expect(libraryAgentRoleLabel("study_coach", resolved)).toBe("Mentor");
    expect(libraryAgentRoleLabel("research", resolved)).toBe("Alpha");
  });

  test("falls back to case-insensitive raphael/luminous when saved ID is null or missing", () => {
    const agents = [
      makeAgent(1, "General"),
      makeAgent(2, "RAPHAEL"),
      makeAgent(3, "luminous"),
    ];
    const resolved = resolveLibraryAgents(agents, {
      libraryStudyCoachAgentId: 99,
      libraryResearchAgentId: null,
    });
    expect(resolved.studyCoach?.id).toBe(2);
    expect(resolved.research?.id).toBe(3);
  });

  test("falls back to first registered agent when neither saved ID nor legacy names exist", () => {
    const agents = [makeAgent(10, "Hermes"), makeAgent(11, "Archivist")];
    const resolved = resolveLibraryAgents(agents, {
      libraryStudyCoachAgentId: null,
      libraryResearchAgentId: 999,
    });
    expect(resolved.studyCoach?.id).toBe(10);
    expect(resolved.research?.id).toBe(10);
    expect(libraryAgentRoleLabel("study_coach", resolved)).toBe("Hermes");
    expect(libraryAgentRoleLabel("research", resolved)).toBe("Hermes");
  });
});
