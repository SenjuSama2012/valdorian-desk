import { computeWritingStats, parseFrontmatter } from "./lyceumModel";

export const X_POST_CHAR_LIMIT = 280;
export const SCRIPT_WORDS_PER_MINUTE = 140;

export type SocialThreadPost = {
  index: number;
  total: number;
  text: string;
  chars: number;
  overLimit: boolean;
};

export type ScriptSegment = {
  index: number;
  startLabel: string;
  endLabel: string;
  words: number;
  cues: string[];
  spokenText: string;
};

function formatTimestamp(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function buildXThread(rawMarkdown: string): {
  posts: SocialThreadPost[];
  hookWarning: string | null;
} {
  const { body } = parseFrontmatter(rawMarkdown);
  const rawChunks = body
    .split(/\n(?:---+|(?=#{2}\s))/g)
    .map((c) => c.replace(/^#{1,6}\s+/, "").trim())
    .filter((c) => c.length > 0);

  const chunks: string[] = [];
  for (const chunk of rawChunks) {
    if (chunk.length <= 265) {
      chunks.push(chunk);
      continue;
    }
    const paragraphs = chunk
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    for (const p of paragraphs) {
      if (p.length <= 265) {
        chunks.push(p);
      } else {
        let rest = p;
        while (rest.length > 265) {
          const splitAt = rest.lastIndexOf(" ", 265);
          const cut = splitAt > 120 ? splitAt : 265;
          chunks.push(rest.slice(0, cut).trim());
          rest = rest.slice(cut).trim();
        }
        if (rest.length > 0) chunks.push(rest);
      }
    }
  }

  const total = chunks.length;
  const posts: SocialThreadPost[] = chunks.map((chunk, i) => {
    const label = total > 1 ? ` (${i + 1}/${total})` : "";
    const text = `${chunk}${label}`;
    return {
      index: i + 1,
      total,
      text,
      chars: text.length,
      overLimit: text.length > X_POST_CHAR_LIMIT,
    };
  });

  const first = posts[0]?.text ?? "";
  let hookWarning: string | null = null;
  if (first.length > 0 && first.length > 240 && !first.includes("?")) {
    hookWarning = "Opening post is dense — consider tightening under 200 chars or leading with a hook.";
  }

  return { posts, hookWarning };
}

export function buildSubstackNote(title: string, rawMarkdown: string): string {
  const { body } = parseFrontmatter(rawMarkdown);
  const paras = body
    .split(/\n{2,}/)
    .map((p) => p.replace(/^#{1,6}\s+/, "").trim())
    .filter((p) => p.length > 0 && !p.startsWith("```"));
  const lead = paras.slice(0, 2).join("\n\n");
  const header = title.trim() ? `${title.trim()}\n\n` : "";
  return `${header}${lead}`.slice(0, 1200);
}

export function buildScriptBreakdown(rawMarkdown: string): {
  totalWords: number;
  totalDurationLabel: string;
  segments: ScriptSegment[];
} {
  const { body } = parseFrontmatter(rawMarkdown);
  const blocks = body
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);

  let cursorSeconds = 0;
  let totalWords = 0;
  const segments: ScriptSegment[] = blocks.map((block, idx) => {
    const cues: string[] = [];
    const cueRe = /\[(?:B-ROLL|VISUAL|SFX|ON SCREEN)[^\]]*\]/gi;
    const found = block.match(cueRe);
    if (found) {
      cues.push(...found);
    }
    const spokenText = block.replace(cueRe, "").replace(/^#{1,6}\s+/, "").trim();
    const words = computeWritingStats(spokenText).words;
    const duration = Math.max(2, Math.round((words / SCRIPT_WORDS_PER_MINUTE) * 60));
    const startLabel = formatTimestamp(cursorSeconds);
    cursorSeconds += duration;
    totalWords += words;
    return {
      index: idx + 1,
      startLabel,
      endLabel: formatTimestamp(cursorSeconds),
      words,
      cues,
      spokenText,
    };
  });

  return {
    totalWords,
    totalDurationLabel: formatTimestamp(cursorSeconds),
    segments,
  };
}
