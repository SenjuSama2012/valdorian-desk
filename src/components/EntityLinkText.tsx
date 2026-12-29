import { Fragment } from "react";
import { useNavigate } from "react-router";
import {
  buildEntityLinkRoute,
  parseEntityLinkTarget,
  type EntityLinkTarget,
} from "../desk/entityLinks";

export type EntityLinkSegment =
  | { type: "text"; value: string }
  | { type: "link"; raw: string; label: string; target: EntityLinkTarget; route: string };

function entityLinkLabel(target: EntityLinkTarget, alias?: string): string {
  if (alias && alias.trim().length > 0) {
    return alias.trim();
  }
  switch (target.kind) {
    case "card":
      return `Card #${target.id}`;
    case "book":
      return `Book #${target.id}`;
    case "draft":
      return `Draft #${target.id}`;
    case "note":
    case "fp": {
      const base = target.relPath.split("/").pop() ?? target.relPath;
      return base.replace(/\.md$/i, "");
    }
  }
}

/**
 * Splits plain text into literal text segments and validated Desk entity-link chips.
 * Skips inline backtick code spans and fenced code blocks cleanly.
 */
export function parseEntityLinkSegments(text: string): EntityLinkSegment[] {
  const segments: EntityLinkSegment[] = [];
  let buf = "";
  let i = 0;
  let inFence = false;
  let inInlineCode = false;

  const flushBuf = () => {
    if (buf.length > 0) {
      segments.push({ type: "text", value: buf });
      buf = "";
    }
  };

  while (i < text.length) {
    // Check fenced code block toggle (``` at start or after newline).
    if (
      text.startsWith("```", i) &&
      (i === 0 || text[i - 1] === "\n") &&
      !inInlineCode
    ) {
      inFence = !inFence;
      buf += "```";
      i += 3;
      continue;
    }

    if (!inFence && text[i] === "`") {
      inInlineCode = !inInlineCode;
      buf += "`";
      i += 1;
      continue;
    }

    if (!inFence && !inInlineCode && text.startsWith("[[", i)) {
      const close = text.indexOf("]]", i + 2);
      if (close !== -1) {
        const inner = text.slice(i + 2, close);
        const pipeIdx = inner.indexOf("|");
        const rawTarget = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
        const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : undefined;
        const parsed = parseEntityLinkTarget(rawTarget);
        if (parsed) {
          flushBuf();
          segments.push({
            type: "link",
            raw: text.slice(i, close + 2),
            label: entityLinkLabel(parsed, alias),
            target: parsed,
            route: buildEntityLinkRoute(parsed),
          });
          i = close + 2;
          continue;
        }
      }
    }

    buf += text[i] ?? "";
    i += 1;
  }

  flushBuf();
  return segments;
}

export function EntityLinkText({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const segments = parseEntityLinkSegments(text);
  const hasLinks = segments.some((s) => s.type === "link");
  if (!hasLinks) {
    return <span className={className}>{text}</span>;
  }
  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.type === "text" ? (
          <Fragment key={`t-${idx}`}>{seg.value}</Fragment>
        ) : (
          <button
            key={`l-${seg.raw}-${idx}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              navigate(seg.route);
            }}
            className="mx-0.5 inline-flex items-center rounded border border-[var(--desk-border)] bg-[var(--desk-accent-soft)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--desk-accent)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--desk-accent)]"
          >
            {seg.label}
          </button>
        ),
      )}
    </span>
  );
}
