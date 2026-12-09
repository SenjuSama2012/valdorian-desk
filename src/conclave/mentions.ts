export type MentionAgent = {
  id: number;
  name: string;
  profile: string | null;
};

export type MentionParse =
  | { ok: true; agentIds: number[] }
  | { ok: false; error: string };

const mentionPattern =
  /(^|[^A-Za-z0-9_])@(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9][A-Za-z0-9_-]*))/g;

function agentMatches(agent: MentionAgent, token: string): boolean {
  const wanted = token.toLowerCase();
  if (agent.name.toLowerCase() === wanted) {
    return true;
  }
  return agent.profile !== null && agent.profile.toLowerCase() === wanted;
}

/// `agents` is the room's seating order. Mentioned agents come back in that order.
export function parseMentions(text: string, agents: readonly MentionAgent[]): MentionParse {
  const withoutFences = text.replace(/```[\s\S]*?```/g, " ");
  const withoutEmails = withoutFences.replace(
    /(^|[^\w.+-])[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g,
    "$1 ",
  );
  const tokens: string[] = [];
  for (const match of withoutEmails.matchAll(mentionPattern)) {
    const token = match[2] ?? match[3] ?? match[4] ?? "";
    if (token.length > 0) {
      tokens.push(token);
    }
  }
  const unknown = tokens.find((token) => !agents.some((agent) => agentMatches(agent, token)));
  if (unknown !== undefined) {
    return { ok: false, error: `Unknown mention @${unknown}.` };
  }
  const agentIds = agents
    .filter((agent) => tokens.some((token) => agentMatches(agent, token)))
    .map((agent) => agent.id);
  return { ok: true, agentIds };
}
