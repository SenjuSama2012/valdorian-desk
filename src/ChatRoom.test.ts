import { describe, expect, it } from "bun:test";
import type { AgentSummary } from "./desk";
import type { HomelabHost } from "./conclave/homelabModel";
import {
  groupAgentsByHost,
  normalizeAgentHostLabel,
  sortAgentsForSidebar,
} from "./ChatRoom";

function makeAgent(
  id: number,
  name: string,
  endpoint: string | null,
  lastActive: string | null,
  role = "assistant",
): AgentSummary {
  return {
    id,
    name,
    role,
    endpoint,
    port: null,
    model: null,
    profile: null,
    env_path: null,
    last_active: lastActive,
    hermes_session_id: null,
    prompt_tokens: 0,
    completion_tokens: 0,
    reasoning_effort: null,
    position: id,
  };
}

describe("ChatRoom agent sidebar organization", () => {
  const hosts: HomelabHost[] = [
    { id: "mainrig", label: "MainRig", hostUrl: "http://mainrig.example.test:8080", envPath: "" },
    { id: "optiplex", label: "Optiplex", hostUrl: "http://optiplex.example.test:8080", envPath: "" },
  ];

  const agents: AgentSummary[] = [
    makeAgent(1, "Zara", "http://mainrig.example.test:8080", "2026-12-10T08:00:00Z", "coder"),
    makeAgent(2, "Alpha", "http://optiplex.example.test:8080", "2026-12-11T10:00:00Z", "research"),
    makeAgent(3, "Diablo", "http://127.0.0.1:8080", "2026-12-11T09:00:00Z", "concierge"),
    makeAgent(4, "Bram", "http://mainrig.example.test:8080", null, "ops"),
  ];

  it("normalizes empty, dash, and local host labels to Local", () => {
    expect(normalizeAgentHostLabel("")).toBe("Local");
    expect(normalizeAgentHostLabel("—")).toBe("Local");
    expect(normalizeAgentHostLabel("local")).toBe("Local");
    expect(normalizeAgentHostLabel("MainRig")).toBe("MainRig");
  });

  it("sorts agents by recent, active_first, alpha_asc, and alpha_desc", () => {
    const statusMap: Record<number, string> = {
      1: "running",
      4: "approval",
    };
    const getStatus = (id: number) => statusMap[id] ?? "idle";

    expect(sortAgentsForSidebar(agents, "recent", getStatus).map((a) => a.name)).toEqual([
      "Alpha",
      "Diablo",
      "Zara",
      "Bram",
    ]);
    expect(sortAgentsForSidebar(agents, "active_first", getStatus).map((a) => a.name)).toEqual([
      "Bram",
      "Zara",
      "Alpha",
      "Diablo",
    ]);
    expect(sortAgentsForSidebar(agents, "alpha_asc", getStatus).map((a) => a.name)).toEqual([
      "Alpha",
      "Bram",
      "Diablo",
      "Zara",
    ]);
    expect(sortAgentsForSidebar(agents, "alpha_desc", getStatus).map((a) => a.name)).toEqual([
      "Zara",
      "Diablo",
      "Bram",
      "Alpha",
    ]);
  });

  it("groups by normalized host, tracks approval/active counts, and filters by query", () => {
    const getStatus = (id: number) => (id === 4 ? "approval" : id === 1 ? "running" : "idle");
    const groups = groupAgentsByHost(agents, hosts, "", "recent", getStatus);

    expect(groups.map((g) => g.host)).toEqual(["Local", "MainRig", "Optiplex"]);
    const mainRig = groups.find((g) => g.host === "MainRig");
    expect(mainRig?.agents.map((a) => a.name)).toEqual(["Zara", "Bram"]);
    expect(mainRig?.approvalCount).toBe(1);
    expect(mainRig?.activeCount).toBe(2);

    // Query filters across name, role, and host label
    const byHost = groupAgentsByHost(agents, hosts, "optiplex", "recent", getStatus);
    expect(byHost).toHaveLength(1);
    expect(byHost[0]?.agents.map((a) => a.name)).toEqual(["Alpha"]);

    // Non-matching query produces empty groups list
    expect(groupAgentsByHost(agents, hosts, "nonexistent-xyz", "recent", getStatus)).toEqual([]);
  });
});
