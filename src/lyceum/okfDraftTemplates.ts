import type { OkfHoldingPacket } from "@/desk";

export type OkfDraftFormat = "essay" | "substack_note" | "x_thread";

export type OkfDraftOutput = {
  title: string;
  body: string;
};

function cleanLine(value: string | null | undefined, fallback = ""): string {
  if (!value) {
    return fallback;
  }
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").trim();
}

function splitIntoChunks(text: string, maxChars: number): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }
  const words = normalized.split(" ");
  const chunks: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = word.slice(0, maxChars);
    } else {
      current = candidate;
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function formatStandingLabel(packet: OkfHoldingPacket): string {
  if (packet.is_principle) {
    return "Principle";
  }
  const standing = cleanLine(packet.standing);
  return standing ? standing : "Under Review";
}

function formatSourceCitationLines(vaultId: string, packet: OkfHoldingPacket): string[] {
  const lines: string[] = [];
  lines.push(`- Holding: [[fp:${vaultId}:${packet.rel_path}]]`);
  const locator = cleanLine(packet.primary_locator);
  if (locator) {
    lines.push(`- Primary locator: ${locator}`);
  }
  for (const raw of packet.raw_excerpts) {
    const rawTitle = cleanLine(raw.title, raw.rel_path);
    const origin = cleanLine(raw.origin_uri);
    lines.push(
      origin ? `- Raw source: ${rawTitle} (${origin})` : `- Raw source: ${rawTitle} (${raw.rel_path})`,
    );
  }
  return lines;
}

/**
 * Pure formatter turning a First Principles OKF v0.3 Holding packet into a
 * structured Markdown draft (Essay, Substack Note, or X Thread).
 * Outputs plain Markdown text only — never raw HTML.
 */
export function formatOkfHoldingDraft(
  format: OkfDraftFormat,
  vaultId: string,
  packet: OkfHoldingPacket,
): OkfDraftOutput {
  const baseTitle = cleanLine(packet.title, "Untitled Holding");
  const standing = formatStandingLabel(packet);
  const holdingExcerpt = cleanLine(packet.holding_body_excerpt);
  const breaker = cleanLine(packet.breaker);
  const foundation = cleanLine(packet.foundation);
  const endVsInstrument = cleanLine(packet.end_vs_instrument);
  const costWhoPays = cleanLine(packet.cost_who_pays);
  const spectator = cleanLine(packet.impartial_spectator_note);
  const scope = cleanLine(packet.scope_qualifier);
  const revisit = cleanLine(packet.revisit_trigger);
  const tensions = packet.tensions.map((t) => cleanLine(t)).filter(Boolean);
  const rawExcerpts = packet.raw_excerpts.slice(0, 5);

  if (format === "essay") {
    const sections: string[] = [
      `# ${baseTitle}`,
      "",
      `> Standing: **${standing}**${packet.status ? ` · Status: ${cleanLine(packet.status)}` : ""}  `,
      `> Source: [[fp:${vaultId}:${packet.rel_path}]]`,
      "",
      "## Thesis",
      holdingExcerpt || "_State the core claim clearly in two or three sentences._",
      "",
      "## Foundation & First Principles",
      foundation || "_What bedrock evidence or observation holds this up?_",
    ];

    if (endVsInstrument || costWhoPays || scope) {
      sections.push("", "## Tradeoffs & Scope");
      if (endVsInstrument) sections.push(`- **End vs. instrument:** ${endVsInstrument}`);
      if (costWhoPays) sections.push(`- **Cost & who pays:** ${costWhoPays}`);
      if (scope) sections.push(`- **Scope qualifier:** ${scope}`);
    }

    if (breaker || spectator || revisit) {
      sections.push("", "## Counter-Case & Limits");
      if (breaker) sections.push(`- **What would break this:** ${breaker}`);
      if (spectator) sections.push(`- **Impartial spectator check:** ${spectator}`);
      if (revisit) sections.push(`- **Revisit trigger:** ${revisit}`);
    }

    if (tensions.length > 0) {
      sections.push("", "## Open Tensions");
      for (const tension of tensions) {
        sections.push(`- ${tension}`);
      }
    }

    if (rawExcerpts.length > 0) {
      sections.push("", "## Evidence Excerpts");
      for (const raw of rawExcerpts) {
        const excerptText = cleanLine(raw.excerpt);
        if (excerptText) {
          sections.push(`> ${excerptText.replace(/\r?\n/g, "\n> ")}`);
          sections.push(`> — ${cleanLine(raw.title, raw.rel_path)}`);
          sections.push("");
        }
      }
    }

    sections.push("", "## References", ...formatSourceCitationLines(vaultId, packet));
    if (packet.truncated) {
      sections.push("", "_Note: Source holding packet was truncated to fit the local size cap._");
    }

    return {
      title: baseTitle,
      body: sections.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
  }

  if (format === "substack_note") {
    const lead = holdingExcerpt ? splitIntoChunks(holdingExcerpt, 380)[0] ?? holdingExcerpt : baseTitle;
    const lines: string[] = [
      `# Note: ${baseTitle}`,
      "",
      lead,
      "",
    ];
    if (foundation) {
      lines.push(`Why it holds: ${foundation}`, "");
    }
    if (breaker) {
      lines.push(`What would change my mind: ${breaker}`, "");
    }
    if (costWhoPays) {
      lines.push(`Who pays the cost: ${costWhoPays}`, "");
    }
    lines.push(`Standing: ${standing} — [[fp:${vaultId}:${packet.rel_path}]]`);
    return {
      title: `Note: ${baseTitle}`,
      body: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
  }

  // format === "x_thread"
  const tweets: string[] = [];
  const hook = holdingExcerpt
    ? splitIntoChunks(holdingExcerpt, 220)[0] ?? baseTitle
    : baseTitle;
  tweets.push(`${baseTitle}\n\n${hook}`);

  if (foundation) {
    for (const chunk of splitIntoChunks(`Foundation: ${foundation}`, 260).slice(0, 2)) {
      tweets.push(chunk);
    }
  }
  if (endVsInstrument) {
    tweets.push(splitIntoChunks(`End vs. instrument: ${endVsInstrument}`, 260)[0] ?? endVsInstrument);
  }
  if (costWhoPays) {
    tweets.push(splitIntoChunks(`Who pays the cost: ${costWhoPays}`, 260)[0] ?? costWhoPays);
  }
  if (breaker) {
    tweets.push(splitIntoChunks(`What would break this: ${breaker}`, 260)[0] ?? breaker);
  }
  if (scope) {
    tweets.push(splitIntoChunks(`Scope: ${scope}`, 260)[0] ?? scope);
  }
  if (rawExcerpts[0]?.excerpt) {
    const quote = splitIntoChunks(cleanLine(rawExcerpts[0].excerpt), 200)[0] ?? "";
    if (quote) {
      tweets.push(`"${quote}" — ${cleanLine(rawExcerpts[0].title, rawExcerpts[0].rel_path)}`);
    }
  }
  tweets.push(`Standing: ${standing}\nSource: [[fp:${vaultId}:${packet.rel_path}]]`);

  const body = [
    `# Thread: ${baseTitle}`,
    "",
    ...tweets.map((tweet, idx) => `### ${idx + 1}/${tweets.length}\n\n${tweet}`),
  ].join("\n\n");

  return {
    title: `Thread: ${baseTitle}`,
    body: body.trim(),
  };
}
