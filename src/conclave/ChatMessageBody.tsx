import { Fragment, useState, type MouseEvent, type ReactNode } from "react";
import { Brain, Check, ChevronDown, ChevronRight, Copy, Eye } from "lucide-react";
import { parseMessageBlocks } from "./homelabModel";

export type SplitThinkResult = {
  thoughts: string[];
  answer: string;
  thinkingOpen: boolean;
};

/** Extracts `<think>...</think>` or `<thinking>...</thinking>` blocks (closed or still streaming). */
export function splitThinkBlocks(raw: string): SplitThinkResult {
  const thoughts: string[] = [];
  let answer = "";
  let thinkingOpen = false;
  let cursor = 0;

  while (cursor < raw.length) {
    const lower = raw.slice(cursor).toLowerCase();
    const openThink = lower.indexOf("<think>");
    const openThinking = lower.indexOf("<thinking>");
    let openOffset = -1;
    let openLen = 0;
    let closeTag = "";

    if (openThink !== -1 && (openThinking === -1 || openThink < openThinking)) {
      openOffset = openThink;
      openLen = "<think>".length;
      closeTag = "</think>";
    } else if (openThinking !== -1) {
      openOffset = openThinking;
      openLen = "<thinking>".length;
      closeTag = "</thinking>";
    }

    if (openOffset === -1) {
      answer += raw.slice(cursor);
      break;
    }

    answer += raw.slice(cursor, cursor + openOffset);
    const bodyStart = cursor + openOffset + openLen;
    const closeRel = raw.slice(bodyStart).toLowerCase().indexOf(closeTag);
    if (closeRel === -1) {
      const body = raw.slice(bodyStart).trim();
      if (body.length > 0) {
        thoughts.push(body);
      }
      thinkingOpen = true;
      break;
    }
    const body = raw.slice(bodyStart, bodyStart + closeRel).trim();
    if (body.length > 0) {
      thoughts.push(body);
    }
    cursor = bodyStart + closeRel + closeTag.length;
  }

  return { thoughts, answer: answer.trim(), thinkingOpen };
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
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void,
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
            {text.slice(i + 1, end)}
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
            {text.slice(i + 2, end)}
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
                {label}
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
    out.push(<Fragment key={key}>{text.slice(i, nextSpecial)}</Fragment>);
    key += 1;
    i = nextSpecial;
  }
  return out;
}

function isPreviewableLang(lang: string): boolean {
  const lower = lang.trim().toLowerCase();
  return lower === "html" || lower === "svg" || lower === "markdown" || lower === "md";
}

function CodeBlock({
  lang,
  text,
  onPreview,
}: {
  lang: string;
  text: string;
  onPreview?: (lang: string, content: string) => void;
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
        <code>{text}</code>
      </pre>
    </div>
  );
}

export function ChatMessageBody({
  content,
  onPreview,
  onLinkClick,
}: {
  content: string;
  onPreview?: (lang: string, content: string) => void;
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const { thoughts, answer, thinkingOpen } = splitThinkBlocks(content);
  const blocks = parseMessageBlocks(answer);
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
              {renderInline(block.text, onLinkClick)}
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
                        {renderInline(header, onLinkClick)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {block.rows.map((row, rIdx) => (
                    <tr key={`tr-${rIdx}`} className="border-b border-border/50 last:border-b-0">
                      {block.headers.map((_, cIdx) => (
                        <td key={`td-${cIdx}`} className="px-2.5 py-1.5">
                          {renderInline(row[cIdx] ?? "", onLinkClick)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (block.kind === "blockquote") {
          return (
            <blockquote
              key={`q-${index}`}
              className="border-l-2 border-primary/50 pl-2.5 italic opacity-90"
            >
              {renderInline(block.text, onLinkClick)}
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
                  {renderInline(item, onLinkClick)}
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
                  {renderInline(item, onLinkClick)}
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={`p-${index}`} className="whitespace-pre-wrap break-words">
            {renderInline(block.text)}
          </p>
        );
      })}
    </div>
  );
}
