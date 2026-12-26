import type { AgentSummary } from "@/desk";
import type { RoomUiState } from "@/desk/roomUiState";

export type LibraryAgentRole = "study_coach" | "research";

export type ResolvedLibraryAgents = {
  studyCoach: AgentSummary | null;
  research: AgentSummary | null;
};

type LibraryAgentRolePrefs = Pick<
  RoomUiState,
  "libraryStudyCoachAgentId" | "libraryResearchAgentId"
>;

function resolveRoleAgent(
  agents: readonly AgentSummary[],
  savedId: number | null,
  legacyName: string,
): AgentSummary | null {
  if (agents.length === 0) {
    return null;
  }
  if (savedId !== null) {
    const byId = agents.find((a) => a.id === savedId);
    if (byId) {
      return byId;
    }
  }
  const needle = legacyName.toLowerCase();
  const byLegacyName = agents.find((a) => a.name.trim().toLowerCase() === needle);
  if (byLegacyName) {
    return byLegacyName;
  }
  return agents[0] ?? null;
}

/**
 * Resolves Library's two configurable agent roles:
 * saved ID (if present in roster) -> case-insensitive legacy name ("raphael" / "luminous")
 * -> first registered agent -> null.
 */
export function resolveLibraryAgents(
  agents: readonly AgentSummary[],
  roomUiState: LibraryAgentRolePrefs,
): ResolvedLibraryAgents {
  return {
    studyCoach: resolveRoleAgent(agents, roomUiState.libraryStudyCoachAgentId, "raphael"),
    research: resolveRoleAgent(agents, roomUiState.libraryResearchAgentId, "luminous"),
  };
}

export function libraryAgentRoleLabel(
  role: LibraryAgentRole,
  resolved: ResolvedLibraryAgents,
): string {
  const agent = role === "study_coach" ? resolved.studyCoach : resolved.research;
  if (agent && agent.name.trim().length > 0) {
    return agent.name.trim();
  }
  return role === "study_coach" ? "Study Coach" : "Research Assistant";
}
