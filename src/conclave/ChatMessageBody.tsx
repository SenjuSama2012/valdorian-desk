import { Fragment, useState, type MouseEvent, type ReactNode } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  Info,
  Lightbulb,
  MessageSquareWarning,
} from "lucide-react";
import { parseMessageBlocks, type CalloutKind } from "./homelabModel";

export type SplitThinkResult = {
  thoughts: string[];
  answer: string;
  thinkingOpen: boolean;
};

const MAX_HIGHLIGHT_MARKS = 200;

/** Extracts `<think>...</think>` or `<thinking>...</thinking>` blocks in linear $O(N)$ time. */
export function splitThinkBlocks(raw: string): SplitThinkResult {
  const thoughts: string[] = [];
  let answer = "";
  let thinkingOpen = false;
  const lower = raw.toLowerCase();
  // Guard against rare Unicode case-folding length shifts so offsets stay exact.
  const canUseLowerIndex = lower.length === raw.length;
  let cursor = 0;

  while (cursor < raw.length) {
    const haystack = canUseLowerIndex ? lower : raw;
    const openThink = haystack.indexOf("<think>", cursor);
    const openThinking = haystack.indexOf("<thinking>", cursor);
    let openIdx = -1;
    let openLen = 0;
    let closeTag = "";

    if (openThink !== -1 && (openThinking === -1 || openThink < openThinking)) {
      openIdx = openThink;
      openLen = "<think>".length;
      closeTag = "</think>";
    } else if (openThinking !== -1) {
      openIdx = openThinking;
      openLen = "<thinking>".length;
      closeTag = "</thinking>";
    }

    if (openIdx === -1) {
      answer += raw.slice(cursor);
      break;
    }

    answer += raw.slice(cursor, openIdx);
    const bodyStart = openIdx + openLen;
    const closeIdx = haystack.indexOf(closeTag, bodyStart);
    if (closeIdx === -1) {
      const body = raw.slice(bodyStart).trim();
      if (body.length > 0) {
        thoughts.push(body);
      }
      thinkingOpen = true;
      break;
    }
    const body = raw.slice(bodyStart, closeIdx).trim();
    if (body.length > 0) {
      thoughts.push(body);
    }
    cursor = closeIdx + closeTag.length;
  }

  return { thoughts, answer: answer.trim(), thinkingOpen };
}

export type HighlightSegment = {
  text: string;
  matched: boolean;
};

/** Literal case-insensitive split capped to `maxMarks` matches (zero regex ReDoS, Unicode-safe). */
export function splitHighlightSegments(
  text: string,
  query: string,
  budget: { remaining: number },
): HighlightSegment[] {
  const needle = query.trim().toLowerCase();
  if (needle.length === 0 || budget.remaining <= 0 || text.length === 0) {
    return [{ text, matched: false }];
  }
  const lower = text.toLowerCase();
  // If Unicode case-folding changed string length, fall back safely without misaligned offsets.
  if (lower.length !== text.length) {
    return [{ text, matched: false }];
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  while (cursor < text.length && budget.remaining > 0) {
    const hit = lower.indexOf(needle, cursor);
    if (hit === -1) {
      break;
    }
    if (hit > cursor) {
      segments.push({ text: text.slice(cursor, hit), matched: false });
    }
    segments.push({ text: text.slice(hit, hit + needle.length), matched: true });
    budget.remaining -= 1;
    cursor = hit + needle.length;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), matched: false });
  }
  return segments;
}

function renderHighlightedText(
  text: string,
  highlightQuery: string | undefined,
  budget: { remaining: number },
  keyPrefix: string,
): ReactNode {
  if (!highlightQuery || highlightQuery.trim().length === 0 || budget.remaining <= 0) {
    return text;
  }
  const parts = splitHighlightSegments(text, highlightQuery, budget);
  if (parts.length === 1 && !parts[0]?.matched) {
    return text;
  }
  return parts.map((part, idx) =>
    part.matched ? (
      <mark
        key={`${keyPrefix}-m-${idx}`}
        className="rounded-xs bg-amber-300/70 px-0.5 text-foreground dark:bg-amber-500/40"
      >
        {part.text}
      </mark>
    ) : (
      <Fragment key={`${keyPrefix}-t-${idx}`}>{part.text}</Fragment>
    ),
  );
}

function ThoughtDisclosure({
  thoughts,
  streaming,
}: {
  thoughts: readonly string[];
  streaming: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  if (thoughts.length === 0) {
    return null;
  }
  const combined = thoughts.join("\n\n");
  return (
    <div className="rounded border border-border/70 bg-muted/40 text-[11px] text-muted-foreground">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center gap-1.5 px-2.5 py-1.5 text-left font-medium hover:text-foreground"
      >
        {expanded ? (
          <ChevronDown size={11} aria-hidden="true" />
        ) : (
          <ChevronRight size={11} aria-hidden="true" />
        )}
        <Brain size={11} className="text-primary" aria-hidden="true" />
        <span>{streaming ? "Thinking…" : "Thought process"}</span>
      </button>
      {expanded ? (
        <div className="max-h-56 overflow-y-auto border-t border-border/60 px-2.5 py-2 whitespace-pre-wrap break-words font-mono text-[10px] leading-relaxed">
          {combined}
        </div>
      ) : null}
    </div>
  );
}

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function renderInline(
  text: string,
  onLinkClick: ((href: string, event: MouseEvent<HTMLAnchorElement>) => void) | undefined,
  highlightQuery: string | undefined,
  budget: { remaining: number },
): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < text.length) {
    if (text[i] === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        out.push(
          <code
            key={key}
            className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground"
          >
            {renderHighlightedText(text.slice(i + 1, end), highlightQuery, budget, `c-${key}`)}
          </code>,
        );
        key += 1;
        i = end + 1;
        continue;
      }
    }
    if (text[i] === "*" && text[i + 1] === "*") {
      const end = text.indexOf("**", i + 2);
      if (end > i + 2) {
        out.push(
          <strong key={key} className="font-semibold">
            {renderHighlightedText(text.slice(i + 2, end), highlightQuery, budget, `b-${key}`)}
          </strong>,
        );
        key += 1;
        i = end + 2;
        continue;
      }
    }
    if (text[i] === "[") {
      const closeLabel = text.indexOf("](", i + 1);
      if (closeLabel > i + 1) {
        const closeHref = text.indexOf(")", closeLabel + 2);
        if (closeHref > closeLabel + 2) {
          const label = text.slice(i + 1, closeLabel);
          const href = text.slice(closeLabel + 2, closeHref).trim();
          if (isSafeHttpUrl(href)) {
            out.push(
              <a
                key={key}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={
                  onLinkClick
                    ? (event) => {
                        onLinkClick(href, event);
                      }
                    : undefined
                }
                className="underline underline-offset-2 hover:opacity-80"
              >
                {renderHighlightedText(label, highlightQuery, budget, `a-${key}`)}
              </a>,
            );
            key += 1;
            i = closeHref + 1;
            continue;
          }
        }
      }
    }

    let nextSpecial = text.length;
    const nextTick = text.indexOf("`", i + 1);
    const nextBold = text.indexOf("**", i + 1);
    const nextLink = text.indexOf("[", i + 1);
    if (nextTick > i && nextTick < nextSpecial) {
      nextSpecial = nextTick;
    }
    if (nextBold > i && nextBold < nextSpecial) {
      nextSpecial = nextBold;
    }
    if (nextLink > i && nextLink < nextSpecial) {
      nextSpecial = nextLink;
    }
    out.push(
      <Fragment key={key}>
        {renderHighlightedText(text.slice(i, nextSpecial), highlightQuery, budget, `p-${key}`)}
      </Fragment>,
    );
    key += 1;
    i = nextSpecial;
  }
  return out;
}

function calloutMeta(kind: CalloutKind): {
  label: string;
  containerClass: string;
  titleClass: string;
  icon: ReactNode;
} {
  switch (kind) {
    case "TIP":
      return {
        label: "Tip",
        containerClass: "border-emerald-500/50 bg-emerald-500/8",
        titleClass: "text-emerald-700 dark:text-emerald-300",
        icon: <Lightbulb size={12} aria-hidden="true" />,
      };
    case "IMPORTANT":
      return {
        label: "Important",
        containerClass: "border-violet-500/50 bg-violet-500/8",
        titleClass: "text-violet-700 dark:text-violet-300",
        icon: <MessageSquareWarning size={12} aria-hidden="true" />,
      };
    case "WARNING":
      return {
        label: "Warning",
        containerClass: "border-amber-500/60 bg-amber-500/10",
        titleClass: "text-amber-700 dark:text-amber-300",
        icon: <AlertTriangle size={12} aria-hidden="true" />,
      };
    case "CAUTION":
      return {
        label: "Caution",
        containerClass: "border-destructive/60 bg-destructive/10",
        titleClass: "text-destructive",
        icon: <AlertOctagon size={12} aria-hidden="true" />,
      };
    default:
      return {
        label: "Note",
        containerClass: "border-sky-500/50 bg-sky-500/8",
        titleClass: "text-sky-700 dark:text-sky-300",
        icon: <Info size={12} aria-hidden="true" />,
      };
  }
}

function isPreviewableLang(lang: string): boolean {
  const lower = lang.trim().toLowerCase();
  return lower === "html" || lower === "svg" || lower === "markdown" || lower === "md";
}

function CodeBlock({
  lang,
  text,
  onPreview,
  highlightQuery,
  budget,
}: {
  lang: string;
  text: string;
  onPreview?: (lang: string, content: string) => void;
  highlightQuery?: string;
  budget: { remaining: number };
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in preview.
    }
  }

  return (
    <div className="my-1.5 overflow-hidden rounded-[var(--desk-radius)] border border-border bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/50 px-2.5 py-1 text-[10px] text-muted-foreground">
        <span className="font-mono">{lang || "code"}</span>
        <div className="flex items-center gap-1">
          {onPreview && isPreviewableLang(lang) ? (
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-primary hover:bg-accent"
              onClick={() => onPreview(lang.trim().toLowerCase(), text)}
            >
              <Eye size={11} aria-hidden="true" />
              Preview
            </button>
          ) : null}
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent hover:text-foreground"
            onClick={() => void copy()}
          >
            {copied ? <Check size={11} aria-hidden="true" /> : <Copy size={11} aria-hidden="true" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
      <pre className="overflow-x-auto p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
        <code>{renderHighlightedText(text, highlightQuery, budget, "code")}</code>
      </pre>
    </div>
  );
}

export function ChatMessageBody({
  content,
  onPreview,
  onLinkClick,
  highlightQuery,
}: {
  content: string;
  onPreview?: (lang: string, content: string) => void;
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
  highlightQuery?: string;
}) {
  const { thoughts, answer, thinkingOpen } = splitThinkBlocks(content);
  const blocks = parseMessageBlocks(answer);
  const budget = { remaining: MAX_HIGHLIGHT_MARKS };
  if (blocks.length === 0 && thoughts.length === 0) {
    return null;
  }
  return (
    <div className="space-y-2 text-xs leading-relaxed">
      <ThoughtDisclosure thoughts={thoughts} streaming={thinkingOpen} />
      {blocks.map((block, index) => {
        if (block.kind === "heading") {
          const sizeClass =
            block.level === 1
              ? "text-sm font-bold"
              : block.level === 2
                ? "text-[13px] font-semibold"
                : "text-xs font-semibold";
          return (
            <p key={`h-${index}`} className={sizeClass}>
              {renderInline(block.text, onLinkClick, highlightQuery, budget)}
            </p>
          );
        }
        if (block.kind === "code") {
          return (
            <CodeBlock
              key={`code-${index}`}
              lang={block.lang}
              text={block.text}
              onPreview={onPreview}
              highlightQuery={highlightQuery}
              budget={budget}
            />
          );
        }
        if (block.kind === "table") {
          return (
            <div
              key={`table-${index}`}
              className="my-1.5 overflow-x-auto rounded-[var(--desk-radius)] border border-border"
            >
              <table className="w-full border-collapse text-left text-[11px]">
                <thead className="bg-muted/60">
                  <tr>
                    {block.headers.map((header, hIdx) => (
                      <th
                        key={`th-${hIdx}`}
                        className="border-b border-border px-2.5 py-1.5 font-semibold"
                      >
                        {renderInline(header, onLinkClick, highlightQuery, budget)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={`tr-${rIdx}`} className="border-b border-border/50 last:border-b-0">
                      {block.headers.map((_, cIdx) => (
                        <td key={`td-${cIdx}`} className="px-2.5 py-1.5">
                          {renderInline(row[cIdx] ?? "", onLinkClick, highlightQuery, budget)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === "callout") {
          const meta = calloutMeta(block.callout);
          return (
            <div
              key={`callout-${index}`}
              className={`rounded-[var(--desk-radius)] border border-l-4 px-3 py-2 ${meta.containerClass}`}
            >
              <div className={`mb-1 flex items-center gap-1.5 text-[11px] font-semibold ${meta.titleClass}`}>
                {meta.icon}
                <span>{meta.label}</span>
              </div>
              {block.text.length > 0 ? (
                <div className="whitespace-pre-wrap break-words text-xs text-foreground">
                  {renderInline(block.text, onLinkClick, highlightQuery, budget)}
                </div>
              ) : null}
            </div>
          );
        }
        if (block.kind === "blockquote") {
          return (
            <blockquote
              key={`q-${index}`}
              className="border-l-2 border-primary/50 pl-2.5 italic opacity-90"
            >
              {renderInline(block.text, onLinkClick, highlightQuery, budget)}
            </blockquote>
          );
        }
        if (block.kind === "hr") {
          return <hr key={`hr-${index}`} className="border-border/70" />;
        }
        if (block.kind === "olist") {
          return (
            <ol key={`ol-${index}`} className="list-decimal space-y-0.5 pl-4">
              {block.items.map((item, itemIdx) => (
                <li key={`ol-item-${itemIdx}`} className="break-words">
                  {renderInline(item, onLinkClick, highlightQuery, budget)}
                </li>
              ))}
            </ol>
          );
        }
        if (block.kind === "list") {
          return (
            <ul key={`list-${index}`} className="list-disc space-y-0.5 pl-4">
              {block.items.map((item, itemIdx) => (
                <li key={`item-${itemIdx}`} className="break-words">
                  {renderInline(item, onLinkClick, highlightQuery, budget)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={`p-${index}`} className="whitespace-pre-wrap break-words">
            {renderInline(block.text, onLinkClick, highlightQuery, budget)}
          </p>
        );
      })}
    </div>
  );
}
