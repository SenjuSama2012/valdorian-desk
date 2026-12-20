import { useState, type MouseEvent, type ReactNode } from "react";
import { useDesk } from "./desk";
import { resolveEntityLinkRoute } from "./desk/entityLinks";
import {
  parseMarkdownBlocks,
  tokenizeInline,
  type CalloutKind,
} from "./markdown/parser";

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
  isWikiLinkResolved?: (rawTarget: string) => boolean;
};

function inline(
  source: string,
  key: string,
  handlers: InlineHandlers | undefined,
  openExternal: (href: string) => void,
): ReactNode[] {
  const tokens = tokenizeInline(source, { wikilinks: true });
  return tokens.map((token, index) => {
    switch (token.kind) {
      case "text":
        return token.text;
      case "code":
        return <code key={`${key}-c${index}`}>{token.text}</code>;
      case "bold":
        return <strong key={`${key}-b${index}`}>{token.text}</strong>;
      case "italic":
        return <em key={`${key}-i${index}`}>{token.text}</em>;
      case "wikilink": {
        const resolved = handlers?.isWikiLinkResolved
          ? handlers.isWikiLinkResolved(token.target)
          : true;
        return (
          <button
            key={`${key}-w${index}`}
            type="button"
            title={
              resolved
                ? `Open ${token.target} (Ctrl/Cmd+Click for split)`
                : `Click to create ${token.target}`
            }
            onClick={(event) => handlers?.onWikiLinkClick?.(token.target, event)}
            className={
              resolved
                ? "inline rounded bg-primary/10 px-1 py-0.5 font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                : "inline rounded border border-dashed border-muted-foreground/50 px-1 py-0.5 font-medium text-muted-foreground hover:border-primary/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            }
          >
            {token.label}
          </button>
        );
      }
      case "link":
        return (
          <a
            key={`${key}-a${index}`}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(event) => {
              if (handlers?.onLinkClick) {
                handlers.onLinkClick(token.href, event);
              } else {
                event.preventDefault();
                openExternal(token.href);
              }
            }}
            className="text-primary underline underline-offset-2 hover:opacity-80"
          >
            {token.label}
          </a>
        );
    }
  });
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
    for (const token of tokenizeInline(text, { wikilinks: true })) {
      switch (token.kind) {
        case "text":
          push("plain", token.text);
          break;
        case "code":
          push("string", `\`${token.text}\``);
          break;
        case "bold":
          push("keyword", "**");
          push("plain", token.text);
          push("keyword", "**");
          break;
        case "italic":
          push("keyword", "*");
          push("plain", token.text);
          push("keyword", "*");
          break;
        case "link":
          push("keyword", `[${token.label}]`);
          push("string", `(${token.href})`);
          break;
        case "wikilink":
          push("keyword", `[[${token.label}]]`);
          break;
      }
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

const MAX_HIGHLIGHT_CODE_BYTES = 50 * 1024;

function highlight(code: string, language: string): ReactNode[] {
  if (code.length > MAX_HIGHLIGHT_CODE_BYTES) {
    return [code];
  }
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
  const options = CHOICES.some((choice) => choice === selected) || selected.length === 0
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

const CALLOUT_LABELS: Record<CalloutKind, string> = {
  NOTE: "Note",
  TIP: "Tip",
  IMPORTANT: "Important",
  WARNING: "Warning",
  CAUTION: "Caution",
  QUOTE: "Quote",
  QUESTION: "Question",
};

function calloutAccentClass(kind: CalloutKind): string {
  switch (kind) {
    case "TIP":
      return "border-emerald-500/60 bg-emerald-500/10";
    case "IMPORTANT":
      return "border-violet-500/60 bg-violet-500/10";
    case "WARNING":
      return "border-amber-500/60 bg-amber-500/10";
    case "CAUTION":
      return "border-destructive/60 bg-destructive/10";
    case "QUOTE":
      return "border-muted-foreground/50 bg-muted/40";
    case "QUESTION":
      return "border-sky-500/60 bg-sky-500/10";
    default:
      return "border-primary/60 bg-accent/40";
  }
}

export function Markdown({
  source,
  onLanguage,
  onToggleCheckbox,
  onWikiLinkClick,
  onLinkClick,
  isWikiLinkResolved,
  headingIds = false,
  focusDim = false,
}: {
  source: string;
  onLanguage?: (line: number, language: string) => void;
  onToggleCheckbox?: (lineIndex: number, checked: boolean) => void;
  onWikiLinkClick?: (target: string, event: MouseEvent<HTMLButtonElement>) => void;
  onLinkClick?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void;
  isWikiLinkResolved?: (rawTarget: string) => boolean;
  headingIds?: boolean;
  focusDim?: boolean;
}) {
  const desk = useDesk();
  const openExternal = (href: string) => {
    void desk.openExternalUrl(href);
  };
  const effectiveWikiLinkClick = (target: string, event: MouseEvent<HTMLButtonElement>) => {
    if (onWikiLinkClick) {
      onWikiLinkClick(target, event);
      return;
    }
    const route = resolveEntityLinkRoute(target);
    if (route && typeof window !== "undefined") {
      event.preventDefault();
      window.dispatchEvent(new CustomEvent("valdorian:navigate", { detail: { route } }));
    }
  };
  const handlers: InlineHandlers = {
    onWikiLinkClick: effectiveWikiLinkClick,
    onLinkClick,
    isWikiLinkResolved,
  };
  const parsed = parseMarkdownBlocks(source);
  const blocks: ReactNode[] = parsed.map((block) => {
    switch (block.kind) {
      case "code":
        return (
          <CodeBlock
            key={`pre-${block.fenceAt}`}
            code={block.code}
            language={block.language}
            onLanguage={(next) => onLanguage?.(block.fenceAt, next)}
          />
        );
      case "hr":
        return <hr key={`hr-${block.lineIndex}`} className="my-3 border-border" />;
      case "heading": {
        const text = inline(block.text, `h-${block.lineIndex}`, handlers, openExternal);
        const hid = headingIds ? `md-heading-${block.lineIndex}` : undefined;
        if (block.level === 1) {
          return (
            <h1 key={`h-${block.lineIndex}`} id={hid}>
              {text}
            </h1>
          );
        }
        if (block.level === 2) {
          return (
            <h2 key={`h-${block.lineIndex}`} id={hid}>
              {text}
            </h2>
          );
        }
        if (block.level === 3) {
          return (
            <h3 key={`h-${block.lineIndex}`} id={hid}>
              {text}
            </h3>
          );
        }
        return (
          <h4 key={`h-${block.lineIndex}`} id={hid} className="text-sm font-semibold">
            {text}
          </h4>
        );
      }
      case "table":
        return (
          <div
            key={`tbl-${block.lineIndex}`}
            className="my-3 overflow-x-auto rounded-[var(--desk-radius)] border border-border"
          >
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-muted/60">
                <tr>
                  {block.headers.map((header, hIdx) => (
                    <th
                      key={`th-${block.lineIndex}-${hIdx}`}
                      className="border-b border-border px-2.5 py-1.5 font-semibold"
                    >
                      {inline(header, `th-${block.lineIndex}-${hIdx}`, handlers, openExternal)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rIdx) => (
                  <tr
                    key={`tr-${block.lineIndex}-${rIdx}`}
                    className="border-b border-border/50 last:border-b-0"
                  >
                    {block.headers.map((_, cIdx) => (
                      <td key={`td-${block.lineIndex}-${rIdx}-${cIdx}`} className="px-2.5 py-1.5">
                        {inline(
                          row[cIdx] ?? "",
                          `td-${block.lineIndex}-${rIdx}-${cIdx}`,
                          handlers,
                          openExternal,
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case "callout":
        return (
          <div
            key={`co-${block.lineIndex}`}
            className={`my-3 rounded-[var(--desk-radius)] border-l-4 px-3 py-2 text-sm ${calloutAccentClass(block.callout)}`}
          >
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-foreground">
              {block.title ?? CALLOUT_LABELS[block.callout]}
            </div>
            {block.body.length > 0 ? (
              <p className="m-0 text-sm text-foreground/90">
                {inline(block.body, `co-b-${block.lineIndex}`, handlers, openExternal)}
              </p>
            ) : null}
          </div>
        );
      case "blockquote":
        return (
          <blockquote key={`q-${block.lineIndex}`}>
            {inline(block.lines.join(" "), `q-${block.lineIndex}`, handlers, openExternal)}
          </blockquote>
        );
      case "list":
        if (block.ordered) {
          return (
            <ol key={`ol-${block.lineIndex}`} className="list-decimal space-y-1 pl-5">
              {block.items.map((item) => (
                <li key={`oli-${item.lineIndex}`}>
                  {inline(item.text, `oli-${item.lineIndex}`, handlers, openExternal)}
                </li>
              ))}
            </ol>
          );
        }
        return (
          <ul key={`ul-${block.lineIndex}`}>
            {block.items.map((item) =>
              item.checked !== undefined ? (
                <li
                  key={`li-${item.lineIndex}`}
                  className="flex list-none items-start gap-2 -ml-4"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    disabled={!onToggleCheckbox}
                    aria-label={item.text || "Task item"}
                    onChange={(event) =>
                      onToggleCheckbox?.(item.lineIndex, event.currentTarget.checked)
                    }
                    className="mt-1 h-3.5 w-3.5 rounded border-border accent-primary"
                  />
                  <span className={item.checked ? "text-muted-foreground line-through" : ""}>
                    {inline(item.text, `li-${item.lineIndex}`, handlers, openExternal)}
                  </span>
                </li>
              ) : (
                <li key={`li-${item.lineIndex}`}>
                  {inline(item.text, `li-${item.lineIndex}`, handlers, openExternal)}
                </li>
              ),
            )}
          </ul>
        );
      case "paragraph":
        return (
          <p key={`p-${block.lineIndex}`}>
            {inline(block.lines.join(" "), `p-${block.lineIndex}`, handlers, openExternal)}
          </p>
        );
    }
  });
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
