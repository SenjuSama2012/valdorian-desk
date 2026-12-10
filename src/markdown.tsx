import { useState, type MouseEvent, type ReactNode } from "react";
import { normalizeSafeHttpUrl } from "./desk";

const CHOICES = [
  "bash",
  "rust",
  "javascript",
  "typescript",
  "tsx",
  "json",
  "css",
  "html",
  "python",
  "markdown",
] as const;

const ALIASES: Record<string, string> = {
  js: "javascript",
  jsx: "tsx",
  ts: "typescript",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  rs: "rust",
  py: "python",
  md: "markdown",
  mdown: "markdown",
  mkd: "markdown",
};

const KEYWORDS: Record<string, string[]> = {
  bash: ["if", "then", "else", "elif", "fi", "for", "while", "do", "done", "case", "esac", "function", "echo", "export", "local", "return", "exit"],
  rust: ["fn", "let", "mut", "const", "pub", "struct", "enum", "impl", "trait", "use", "mod", "where", "match", "if", "else", "for", "while", "loop", "return", "self", "Self", "async", "await", "move", "ref", "type", "in"],
  javascript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "extends", "new", "this", "import", "export", "from", "default", "async", "await", "try", "catch", "throw", "typeof", "switch", "case", "break", "continue"],
  typescript: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "extends", "new", "this", "import", "export", "from", "default", "async", "await", "try", "catch", "throw", "typeof", "interface", "type", "public", "private", "protected", "readonly", "as", "implements", "enum", "switch", "case", "break", "continue"],
  tsx: ["const", "let", "var", "function", "return", "if", "else", "for", "while", "class", "extends", "new", "this", "import", "export", "from", "default", "async", "await", "try", "catch", "throw", "typeof", "interface", "type", "public", "private", "protected", "readonly", "as", "implements", "enum", "switch", "case", "break", "continue"],
  json: ["true", "false", "null"],
  python: ["def", "class", "if", "elif", "else", "for", "while", "return", "import", "from", "as", "try", "except", "finally", "with", "pass", "lambda", "yield", "True", "False", "None", "and", "or", "not", "in", "is"],
};

function canonical(language: string): string {
  const name = language.trim().toLowerCase();
  if (name.length === 0) {
    return "";
  }
  return ALIASES[name] ?? name;
}

type InlineHandlers = {
  onWikiLinkClick?: (target: string, event: MouseEvent<HTMLButtonElement>) => void;
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
};

function inline(source: string, key: string, handlers?: InlineHandlers): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[\[[^[\]]+\]\]|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(source)) !== null) {
    if (match.index > last) {
      nodes.push(source.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(<code key={`${key}-c${index}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={`${key}-b${index}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith("[[")) {
      const inner = token.slice(2, -2);
      const pipe = inner.indexOf("|");
      const target = (pipe >= 0 ? inner.slice(0, pipe) : inner).trim();
      const label = (pipe >= 0 ? inner.slice(pipe + 1) : inner).trim();
      nodes.push(
        <button
          key={`${key}-w${index}`}
          type="button"
          onClick={(event) => handlers?.onWikiLinkClick?.(target, event)}
          className="inline rounded bg-primary/10 px-1 py-0.5 font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {label}
        </button>,
      );
    } else if (token.startsWith("[")) {
      const split = token.indexOf("](");
      const label = token.slice(1, split);
      const href = token.slice(split + 2, -1).trim();
      const safeHref = normalizeSafeHttpUrl(href);
      if (safeHref) {
        nodes.push(
          <a
            key={`${key}-a${index}`}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={
              handlers?.onLinkClick
                ? (event) => {
                    handlers.onLinkClick?.(safeHref, event);
                  }
                : undefined
            }
            className="text-primary underline underline-offset-2 hover:opacity-80"
          >
            {label}
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(<em key={`${key}-i${index}`}>{token.slice(1, -1)}</em>);
    }
    last = match.index + token.length;
    index += 1;
  }
  if (last < source.length) {
    nodes.push(source.slice(last));
  }
  return nodes;
}

function highlightMarkdown(code: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let key = 0;
  const push = (kind: string, text: string) => {
    if (text.length === 0) {
      return;
    }
    nodes.push(
      kind === "plain" ? (
        text
      ) : (
        <span key={`${kind}-${key}`} className={`tok-${kind}`}>
          {text}
        </span>
      ),
    );
    key += 1;
  };
  const pushInline = (text: string) => {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
    let last = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) {
        push("plain", text.slice(last, match.index));
      }
      const token = match[0];
      if (token.startsWith("`")) {
        push("string", token);
      } else if (token.startsWith("[")) {
        const split = token.indexOf("](");
        push("keyword", token.slice(0, split + 1));
        push("string", token.slice(split + 1));
      } else {
        push("keyword", token.slice(0, token.startsWith("**") ? 2 : 1));
        push("plain", token.slice(token.startsWith("**") ? 2 : 1, token.startsWith("**") ? -2 : -1));
        push("keyword", token.slice(token.startsWith("**") ? -2 : -1));
      }
      last = match.index + token.length;
    }
    if (last < text.length) {
      push("plain", text.slice(last));
    }
  };
  const lines = code.split("\n");
  lines.forEach((line, lineIndex) => {
    if (lineIndex > 0) {
      push("plain", "\n");
    }
    const heading = /^(#{1,6}\s)/.exec(line);
    const quote = /^(>\s)/.exec(line);
    const item = /^([-*]\s|\d+\.\s)/.exec(line);
    const mark = heading?.[1] ?? quote?.[1] ?? item?.[1] ?? "";
    if (mark.length > 0) {
      push("keyword", mark);
      pushInline(line.slice(mark.length));
      return;
    }
    pushInline(line);
  });
  return nodes;
}

function highlight(code: string, language: string): ReactNode[] {
  const lang = canonical(language);
  if (lang === "markdown") {
    return highlightMarkdown(code);
  }
  const keywords = new Set(KEYWORDS[lang] ?? []);
  const hashComment = lang === "bash" || lang === "python";
  const slashComment = lang !== "bash" && lang !== "python" && lang !== "json";
  const blockComment = lang === "css" || lang === "javascript" || lang === "typescript" || lang === "tsx" || lang === "rust";
  const tags = lang === "html" || lang === "tsx";
  const nodes: ReactNode[] = [];
  let index = 0;
  let key = 0;
  const push = (kind: string, text: string) => {
    if (text.length === 0) {
      return;
    }
    nodes.push(
      kind === "plain" ? text : (
        <span key={`${kind}-${key}`} className={`tok-${kind}`}>
          {text}
        </span>
      ),
    );
    key += 1;
  };
  while (index < code.length) {
    if (slashComment && code.startsWith("//", index)) {
      const end = code.indexOf("\n", index);
      const stop = end === -1 ? code.length : end;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    if (hashComment && code[index] === "#" && (index === 0 || code[index - 1] !== "\\")) {
      const end = code.indexOf("\n", index);
      const stop = end === -1 ? code.length : end;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    if (blockComment && code.startsWith("/*", index)) {
      const end = code.indexOf("*/", index + 2);
      const stop = end === -1 ? code.length : end + 2;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    if (lang === "html" && code.startsWith("<!--", index)) {
      const end = code.indexOf("-->", index + 4);
      const stop = end === -1 ? code.length : end + 3;
      push("comment", code.slice(index, stop));
      index = stop;
      continue;
    }
    const quote = code[index];
    if (quote === '"' || quote === "'" || quote === "`") {
      let cursor = index + 1;
      while (cursor < code.length && code[cursor] !== quote) {
        cursor += code[cursor] === "\\" ? 2 : 1;
      }
      const stop = Math.min(cursor + 1, code.length);
      push("string", code.slice(index, stop));
      index = stop;
      continue;
    }
    if (tags && code[index] === "<") {
      push("plain", "<");
      index += 1;
      if (code[index] === "/") {
        push("plain", "/");
        index += 1;
      }
      let cursor = index;
      while (cursor < code.length && /[A-Za-z0-9:-]/.test(code[cursor])) {
        cursor += 1;
      }
      if (cursor > index) {
        push("keyword", code.slice(index, cursor));
      }
      index = cursor;
      continue;
    }
    if (/[0-9]/.test(code[index]) && (index === 0 || /[\s([\]{}=,:+-]/.test(code[index - 1]))) {
      let cursor = index;
      while (cursor < code.length && /[0-9a-fxA-FX._]/.test(code[cursor])) {
        cursor += 1;
      }
      push("number", code.slice(index, cursor));
      index = cursor;
      continue;
    }
    if (/[A-Za-z_]/.test(code[index])) {
      let cursor = index + 1;
      while (cursor < code.length && /[A-Za-z0-9_]/.test(code[cursor])) {
        cursor += 1;
      }
      const word = code.slice(index, cursor);
      push(keywords.has(word) ? "keyword" : "plain", word);
      index = cursor;
      continue;
    }
    push("plain", code[index]);
    index += 1;
  }
  return nodes;
}

function fenceLanguage(line: string): string {
  return line.slice(3).trim().split(/\s+/)[0] ?? "";
}

function CodeBlock({
  code,
  language,
  onLanguage,
}: {
  code: string;
  language: string;
  onLanguage?: (language: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const selected = canonical(language);
  const options = CHOICES.includes(selected as (typeof CHOICES)[number]) || selected.length === 0
    ? CHOICES
    : [selected, ...CHOICES];

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const area = document.createElement("textarea");
      area.value = code;
      document.body.appendChild(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  }

  return (
    <div className="code-block">
      <div className="code-bar">
        <select
          className="code-lang"
          aria-label="Language"
          value={selected}
          onChange={(event) => onLanguage?.(event.currentTarget.value)}
        >
          <option value="">plain</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="code-copy"
          aria-label={copied ? "Copied" : "Copy code"}
          onClick={() => void copy()}
        >
          {copied ? (
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 8.5 6.2 12 13 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="5.5" y="5.5" width="8" height="8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.3" />
              <path d="M4 10.5V3.8A1.3 1.3 0 0 1 5.3 2.5H11" fill="none" stroke="currentColor" strokeWidth="1.3" />
            </svg>
          )}
        </button>
      </div>
      <pre>
        <code>{highlight(code, selected)}</code>
      </pre>
    </div>
  );
}

function splitPipeRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isPipeSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) {
    return false;
  }
  const cells = splitPipeRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
}

const CALLOUT_LABELS: Record<string, string> = {
  NOTE: "Note",
  TIP: "Tip",
  WARNING: "Warning",
  QUOTE: "Quote",
  QUESTION: "Question",
};

export function Markdown({
  source,
  onLanguage,
  onToggleCheckbox,
  onWikiLinkClick,
  onLinkClick,
  headingIds = false,
  focusDim = false,
}: {
  source: string;
  onLanguage?: (line: number, language: string) => void;
  onToggleCheckbox?: (lineIndex: number, checked: boolean) => void;
  onWikiLinkClick?: (target: string, event: MouseEvent<HTMLButtonElement>) => void;
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
  headingIds?: boolean;
  focusDim?: boolean;
}) {
  const handlers: InlineHandlers = { onWikiLinkClick, onLinkClick };
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? "";
    if (line.startsWith("```")) {
      const fenceAt = index;
      const language = fenceLanguage(line);
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] ?? "").startsWith("```")) {
        code.push(lines[index] ?? "");
        index += 1;
      }
      index += 1;
      blocks.push(
        <CodeBlock
          key={`pre-${fenceAt}`}
          code={code.join("\n")}
          language={language}
          onLanguage={(next) => onLanguage?.(fenceAt, next)}
        />,
      );
      continue;
    }
    if (line.trim().length === 0) {
      index += 1;
      continue;
    }
    if (/^[-*_]{3,}\s*$/.test(line.trim())) {
      blocks.push(<hr key={`hr-${index}`} className="my-3 border-border" />);
      index += 1;
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (heading) {
      const text = inline(heading[2] ?? "", `h-${index}`, handlers);
      const level = (heading[1] ?? "#").length;
      const hid = headingIds ? `md-heading-${index}` : undefined;
      if (level === 1) {
        blocks.push(
          <h1 key={`h-${index}`} id={hid}>
            {text}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2 key={`h-${index}`} id={hid}>
            {text}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={`h-${index}`} id={hid}>
            {text}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={`h-${index}`} id={hid} className="text-sm font-semibold">
            {text}
          </h4>,
        );
      }
      index += 1;
      continue;
    }
    // GFM Pipe Table
    if (line.includes("|") && index + 1 < lines.length && isPipeSeparator(lines[index + 1] ?? "")) {
      const tableStart = index;
      const headers = splitPipeRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? "").includes("|")) {
        rows.push(splitPipeRow(lines[index] ?? ""));
        index += 1;
      }
      blocks.push(
        <div
          key={`tbl-${tableStart}`}
          className="my-3 overflow-x-auto rounded-[var(--desk-radius)] border border-border"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-muted/60">
              <tr>
                {headers.map((header, hIdx) => (
                  <th
                    key={`th-${tableStart}-${hIdx}`}
                    className="border-b border-border px-2.5 py-1.5 font-semibold"
                  >
                    {inline(header, `th-${tableStart}-${hIdx}`, handlers)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr key={`tr-${tableStart}-${rIdx}`} className="border-b border-border/50 last:border-b-0">
                  {headers.map((_, cIdx) => (
                    <td key={`td-${tableStart}-${rIdx}-${cIdx}`} className="px-2.5 py-1.5">
                      {inline(row[cIdx] ?? "", `td-${tableStart}-${rIdx}-${cIdx}`, handlers)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    // Obsidian Callout or Blockquote
    if (line.startsWith(">")) {
      const quoteStart = index;
      const calloutMatch = /^>\s*\[!(NOTE|TIP|WARNING|QUOTE|QUESTION)\]\s*(.*)$/i.exec(line);
      if (calloutMatch) {
        const kind = (calloutMatch[1] ?? "NOTE").toUpperCase();
        const calloutTitle = (calloutMatch[2] ?? "").trim() || CALLOUT_LABELS[kind] || kind;
        const bodyLines: string[] = [];
        index += 1;
        while (index < lines.length && (lines[index] ?? "").startsWith(">")) {
          bodyLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
          index += 1;
        }
        const accentClass =
          kind === "WARNING"
            ? "border-[var(--desk-warn)] bg-[var(--desk-warn)]/10"
            : "border-primary/60 bg-accent/40";
        blocks.push(
          <div
            key={`co-${quoteStart}`}
            className={`my-3 rounded-[var(--desk-radius)] border-l-4 px-3 py-2 text-sm ${accentClass}`}
          >
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-foreground">
              {calloutTitle}
            </div>
            {bodyLines.length > 0 ? (
              <p className="m-0 text-sm text-foreground/90">
                {inline(bodyLines.join(" "), `co-b-${quoteStart}`, handlers)}
              </p>
            ) : null}
          </div>,
        );
        continue;
      }
      const quoteLines: string[] = [];
      while (index < lines.length && (lines[index] ?? "").startsWith(">")) {
        quoteLines.push((lines[index] ?? "").replace(/^>\s?/, ""));
        index += 1;
      }
      blocks.push(
        <blockquote key={`q-${quoteStart}`}>
          {inline(quoteLines.join(" "), `q-${quoteStart}`, handlers)}
        </blockquote>,
      );
      continue;
    }
    // Unordered list / Task checklist
    if (/^[-*]\s+/.test(line)) {
      const items: ReactNode[] = [];
      const start = index;
      while (index < lines.length && /^[-*]\s+/.test(lines[index] ?? "")) {
        const curLine = lines[index] ?? "";
        const lineIdx = index;
        const taskMatch = /^[-*]\s+\[([ xX])\]\s*(.*)$/.exec(curLine);
        if (taskMatch) {
          const checked = (taskMatch[1] ?? " ").toLowerCase() === "x";
          const taskText = taskMatch[2] ?? "";
          items.push(
            <li key={`li-${lineIdx}`} className="flex list-none items-start gap-2 -ml-4">
              <input
                type="checkbox"
                checked={checked}
                disabled={!onToggleCheckbox}
                aria-label={taskText || "Task item"}
                onChange={(event) => onToggleCheckbox?.(lineIdx, event.currentTarget.checked)}
                className="mt-1 h-3.5 w-3.5 rounded border-border accent-primary"
              />
              <span className={checked ? "text-muted-foreground line-through" : ""}>
                {inline(taskText, `li-${lineIdx}`, handlers)}
              </span>
            </li>,
          );
        } else {
          items.push(
            <li key={`li-${lineIdx}`}>
              {inline(curLine.replace(/^[-*]\s+/, ""), `li-${lineIdx}`, handlers)}
            </li>,
          );
        }
        index += 1;
      }
      blocks.push(<ul key={`ul-${start}`}>{items}</ul>);
      continue;
    }
    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      const start = index;
      while (index < lines.length && /^\d+\.\s+/.test(lines[index] ?? "")) {
        const curLine = lines[index] ?? "";
        items.push(
          <li key={`oli-${index}`}>
            {inline(curLine.replace(/^\d+\.\s+/, ""), `oli-${index}`, handlers)}
          </li>,
        );
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${start}`} className="list-decimal space-y-1 pl-5">
          {items}
        </ol>,
      );
      continue;
    }
    const paragraph = [line];
    const start = index;
    index += 1;
    while (
      index < lines.length &&
      (lines[index] ?? "").trim().length > 0 &&
      !/^(#{1,4}\s|[-*]\s|\d+\.\s|>|```|[-*_]{3,}\s*$)/.test(lines[index] ?? "")
    ) {
      paragraph.push(lines[index] ?? "");
      index += 1;
    }
    blocks.push(<p key={`p-${start}`}>{inline(paragraph.join(" "), `p-${start}`, handlers)}</p>);
  }
  if (blocks.length === 0) {
    return <p className="text-xs text-muted-foreground">The page is blank.</p>;
  }
  return (
    <div
      className={
        focusDim
          ? "preview-body [&>*]:opacity-65 [&>*:hover]:opacity-100 [&>*]:transition-opacity"
          : "preview-body"
      }
    >
      {blocks}
    </div>
  );
}

export function setFenceLanguage(source: string, line: number, language: string): string {
  const normalized = source.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (!lines[line]?.startsWith("```")) {
    return source;
  }
  lines[line] = language.length > 0 ? `\`\`\`${language}` : "```";
  return lines.join("\n");
}
