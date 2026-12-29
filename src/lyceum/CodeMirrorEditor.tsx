import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown } from "@codemirror/lang-markdown";
import { Compartment, EditorState, Prec, RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import { BUILTIN_AGENT_PLAYBOOKS, renderPlaybookPrompt } from "@/conclave/agentPlaybooks";
import { Bot, CheckSquare, MessageSquarePlus, Quote, Sparkles } from "lucide-react";
import { buildMarginaliaAnchor, type MarginaliaAnchor } from "./marginaliaAnchor";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import {
  planListIndentChanges,
  planMarkdownAutoPair,
  planSmartEnter,
  shouldBackspaceDeletePair,
} from "./markdownErgonomics";
import {
  findEnclosingWikiLink,
  isInsideInlineCodeSpan,
  parseWikiLinkRaw,
} from "./wikilinkModel";
import {
  expandTemplateTokens,
  formatLocalDateParts,
  mergeSlashMenuItems,
  type SlashMenuEntry,
} from "./snippets";
import type { LyceumSnippet } from "@/desk";

export type CodeMirrorEditorHandle = {
  insertAtCursor: (text: string) => void;
  replaceSelection: (text: string) => void;
  scrollToLine: (lineNumber: number) => void;
  selectRange: (from: number, to: number) => void;
  getSelection: () => { text: string; surrounding: string };
  focus: () => void;
};

export type CiteCandidate = {
  id: string;
  key: string;
  label: string;
  kind: "book" | "source" | "fp";
  referenceLine: string;
  quoteText: string;
  wikilink: string;
};

export type CiteInsertMode = "footnote" | "quote" | "wikilink";

type SlashItem = {
  readonly id: string;
  readonly label: string;
  readonly snippet: string;
};

const SLASH_ITEMS: readonly SlashItem[] = [
  { id: "h2", label: "Heading 2", snippet: "## " },
  { id: "h3", label: "Heading 3", snippet: "### " },
  { id: "callout", label: "Callout [!NOTE]", snippet: "> [!NOTE] Note\n> " },
  { id: "checklist", label: "Checklist Item", snippet: "- [ ] " },
  { id: "code", label: "Code Block", snippet: "```ts\n\n```" },
  {
    id: "table",
    label: "Markdown Table",
    snippet: "| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |\n",
  },
  { id: "quote", label: "Blockquote", snippet: "> " },
  { id: "cite", label: "Cite Source (/cite)", snippet: "" },
] as const;

const MAX_CACHED_STATES = 40;

function cacheEditorState(cache: Map<string, EditorState>, cacheKey: string, state: EditorState) {
  if (cache.has(cacheKey)) {
    cache.delete(cacheKey);
  }
  cache.set(cacheKey, state);
  if (cache.size > MAX_CACHED_STATES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) {
      cache.delete(oldest);
    }
  }
}

type RangeDeco = { from: number; to: number; deco: Decoration };

const TASK_LIST_LINE_RE = /^(\s*[-*+]\s+)(\[([ xX])\])(\s+)/;
const FENCE_OPEN_RE = /^\s*(`{3,}|~{3,})/;

/**
 * Returns true if `offsetInLine` sits inside an unclosed inline backtick code span
 * on `lineText` (supporting single or multi-backtick spans).
 */
export function isInsideInlineBackticks(lineText: string, offsetInLine: number): boolean {
  return isInsideInlineCodeSpan(lineText, offsetInLine);
}

/**
 * Computes auto-paired insertion for typing `[` at `offsetInLine`.
 * Thin wrapper around `planMarkdownAutoPair` preserved for existing imports/tests.
 */
export function planBracketAutoPair(
  lineText: string,
  offsetInLine: number,
  inFence: boolean,
): { insert: string; cursorOffset: number } | null {
  const plan = planMarkdownAutoPair(
    lineText,
    offsetInLine,
    "[",
    inFence,
    isInsideInlineBackticks(lineText, offsetInLine),
  );
  if (!plan || plan.skipOnly) {
    return null;
  }
  return { insert: plan.insert, cursorOffset: plan.cursorOffset };
}

/**
 * Consumes up to 2 immediately trailing `]` characters after `cursor`
 * when completing a wiki-link (`[[Title]]`), preventing `[[Title]]]]`.
 */
export function computeWikiReplacementEnd(trailingAfterCursor: string, cursor: number): number {
  if (trailingAfterCursor.startsWith("]]")) {
    return cursor + 2;
  }
  if (trailingAfterCursor.startsWith("]")) {
    return cursor + 1;
  }
  return cursor;
}

class TaskCheckboxWidget extends WidgetType {
  constructor(
    private readonly checked: boolean,
    private readonly tokenFrom: number,
    private readonly readOnly: boolean,
  ) {
    super();
  }

  eq(other: TaskCheckboxWidget): boolean {
    return (
      other.checked === this.checked &&
      other.tokenFrom === this.tokenFrom &&
      other.readOnly === this.readOnly
    );
  }

  toDOM(view: EditorView): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = this.checked;
    input.disabled = this.readOnly;
    input.className = "cm-lp-task-checkbox align-middle mr-1 cursor-pointer accent-primary";
    input.setAttribute("aria-label", this.checked ? "Completed task" : "Incomplete task");
    input.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    input.addEventListener("click", (event) => {
      event.preventDefault();
      if (this.readOnly || view.state.readOnly) {
        return;
      }
      const nextToken = this.checked ? "[ ]" : "[x]";
      view.dispatch({
        changes: { from: this.tokenFrom, to: this.tokenFrom + 3, insert: nextToken },
      });
    });
    return input;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function computeFencedLines(view: EditorView, maxLine: number): Set<number> {
  const fenced = new Set<number>();
  let openMarker: string | null = null;
  const limit = Math.min(maxLine, view.state.doc.lines);
  for (let n = 1; n <= limit; n += 1) {
    const text = view.state.doc.line(n).text;
    const match = FENCE_OPEN_RE.exec(text);
    if (match) {
      const marker = match[1] ?? "";
      if (openMarker === null) {
        openMarker = marker;
        fenced.add(n);
      } else if (marker[0] === openMarker[0] && marker.length >= openMarker.length) {
        fenced.add(n);
        openMarker = null;
      } else {
        fenced.add(n);
      }
    } else if (openMarker !== null) {
      fenced.add(n);
    }
  }
  return fenced;
}

function buildLivePreviewDecorations(
  view: EditorView,
  livePreview: boolean,
  focusDim: boolean,
  isWikiLinkResolved?: (rawTarget: string) => boolean,
): DecorationSet {
  const ranges: RangeDeco[] = [];
  const sel = view.state.selection.main;
  const activeStartLine = view.state.doc.lineAt(sel.from).number;
  const activeEndLine = view.state.doc.lineAt(sel.to).number;

  let maxVisibleLine = 1;
  if (livePreview) {
    for (const { to } of view.visibleRanges) {
      const n = view.state.doc.lineAt(to).number;
      if (n > maxVisibleLine) {
        maxVisibleLine = n;
      }
    }
  }
  const fencedLines = livePreview ? computeFencedLines(view, maxVisibleLine) : new Set<number>();

  // Determine active paragraph bounds for Focus Dim
  let paraStart = activeStartLine;
  let paraEnd = activeEndLine;
  if (focusDim) {
    while (paraStart > 1 && view.state.doc.line(paraStart - 1).text.trim().length > 0) {
      paraStart -= 1;
    }
    while (
      paraEnd < view.state.doc.lines &&
      view.state.doc.line(paraEnd + 1).text.trim().length > 0
    ) {
      paraEnd += 1;
    }
  }

  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      const isCursorLine = line.number >= activeStartLine && line.number <= activeEndLine;
      const text = line.text;

      if (focusDim && (line.number < paraStart || line.number > paraEnd)) {
        ranges.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({ class: "cm-lp-dimmed" }),
        });
      }

      if (livePreview && !fencedLines.has(line.number)) {
        const taskMatch = !isCursorLine ? TASK_LIST_LINE_RE.exec(text) : null;
        if (taskMatch) {
          const prefixLen = (taskMatch[1] ?? "").length;
          const checked = (taskMatch[3] ?? " ").toLowerCase() === "x";
          const tokenFrom = line.from + prefixLen;
          ranges.push({
            from: tokenFrom,
            to: tokenFrom + 3,
            deco: Decoration.replace({
              widget: new TaskCheckboxWidget(checked, tokenFrom, view.state.readOnly),
            }),
          });
        }
        const headingMatch = /^(#{1,4})(\s+)(.*)$/.exec(text);
        if (headingMatch) {
          const level = (headingMatch[1] ?? "#").length;
          ranges.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({ class: `cm-lp-h${level}` }),
          });
          if (!isCursorLine) {
            const prefixLen = (headingMatch[1]?.length ?? 0) + (headingMatch[2]?.length ?? 0);
            ranges.push({
              from: line.from,
              to: line.from + prefixLen,
              deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
            });
          }
        } else if (text.startsWith(">")) {
          ranges.push({
            from: line.from,
            to: line.from,
            deco: Decoration.line({ class: "cm-lp-quote" }),
          });
        }

        // Inline decorations on non-cursor lines
        if (!isCursorLine) {
          const patterns: Array<{ re: RegExp; cls: string; markLen: number }> = [
            { re: /\*\*([^*\n]+)\*\*/g, cls: "cm-lp-bold", markLen: 2 },
            { re: /(?<!\*)\*([^*\n]+)\*(?!\*)/g, cls: "cm-lp-italic", markLen: 1 },
            { re: /`([^`\n]+)`/g, cls: "cm-lp-code", markLen: 1 },
          ];
          for (const { re, cls, markLen } of patterns) {
            let match: RegExpExecArray | null;
            re.lastIndex = 0;
            while ((match = re.exec(text)) !== null) {
              const start = line.from + match.index;
              const end = start + match[0].length;
              if (end - start <= markLen * 2) {
                continue;
              }
              ranges.push({
                from: start,
                to: start + markLen,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
              ranges.push({
                from: start + markLen,
                to: end - markLen,
                deco: Decoration.mark({ class: cls }),
              });
              ranges.push({
                from: end - markLen,
                to: end,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
            }
          }

          // Wikilinks (skip inside inline backtick code spans and skip ![[transclusion]]; support [[Target|Alias]] & [[Target#Heading]])
          const wikiRe = /(?<!!)\[\[([^[\]\n]+)\]\]/g;
          let wm: RegExpExecArray | null;
          while ((wm = wikiRe.exec(text)) !== null) {
            if (isInsideInlineCodeSpan(text, wm.index)) {
              continue;
            }
            const rawInner = wm[1] ?? "";
            if (!rawInner.trim()) continue;
            const parsed = parseWikiLinkRaw(rawInner);
            const start = line.from + wm.index;
            const end = start + wm[0].length;
            const resolved = isWikiLinkResolved ? isWikiLinkResolved(rawInner) : true;
            const cls = resolved ? "cm-lp-wikilink" : "cm-lp-wikilink-unresolved";
            const tooltip = resolved
              ? `Open ${parsed.target || `#${parsed.heading ?? ""}`} (Ctrl/Cmd+Click for split)`
              : `Click to create ${parsed.target}`;
            const attrs = {
              "data-wikilink-target": rawInner,
              title: tooltip,
            };

            const pipeRel = rawInner.indexOf("|");
            if (pipeRel >= 0 && parsed.alias) {
              const aliasStart = start + 2 + pipeRel + 1;
              ranges.push({
                from: start,
                to: aliasStart,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
              ranges.push({
                from: aliasStart,
                to: end - 2,
                deco: Decoration.mark({ class: cls, attributes: attrs }),
              });
              ranges.push({
                from: end - 2,
                to: end,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
            } else {
              ranges.push({
                from: start,
                to: start + 2,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
              ranges.push({
                from: start + 2,
                to: end - 2,
                deco: Decoration.mark({ class: cls, attributes: attrs }),
              });
              ranges.push({
                from: end - 2,
                to: end,
                deco: Decoration.mark({ class: "cm-lp-mark-hidden" }),
              });
            }
          }
        }
      }

      if (line.to >= to) {
        break;
      }
      pos = line.to + 1;
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  for (const r of ranges) {
    builder.add(r.from, r.to, r.deco);
  }
  return builder.finish();
}

function makeLivePreviewPlugin(
  livePreview: boolean,
  focusDim: boolean,
  getIsWikiLinkResolved?: () => ((rawTarget: string) => boolean) | undefined,
): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildLivePreviewDecorations(
          view,
          livePreview,
          focusDim,
          getIsWikiLinkResolved?.(),
        );
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildLivePreviewDecorations(
            update.view,
            livePreview,
            focusDim,
            getIsWikiLinkResolved?.(),
          );
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}

function wrapSelection(view: EditorView, before: string, after: string): boolean {
  const { from, to } = view.state.selection.main;
  const selected = view.state.sliceDoc(from, to);
  view.dispatch({
    changes: { from, to, insert: `${before}${selected}${after}` },
    selection: { anchor: from + before.length, head: from + before.length + selected.length },
  });
  return true;
}

const baseTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "transparent",
    color: "var(--desk-ink)",
    fontSize: "0.95rem",
    lineHeight: "var(--editor-line-height, 1.7em)",
  },
  ".cm-scroller": {
    overflow: "auto",
    fontFamily: "inherit",
    padding: "16px 20px 64px",
  },
  ".cm-content": {
    caretColor: "var(--desk-accent)",
    maxWidth: "var(--desk-prose-measure, 68ch)",
    margin: "0 auto",
  },
  ".cm-focused": {
    outline: "none",
  },
  ".cm-line": {
    padding: "1px 0",
  },
  ".cm-lp-h1": {
    fontSize: "1.65rem",
    fontWeight: "700",
    lineHeight: "1.3",
    paddingTop: "10px",
    paddingBottom: "4px",
  },
  ".cm-lp-h2": {
    fontSize: "1.3rem",
    fontWeight: "650",
    lineHeight: "1.35",
    paddingTop: "8px",
    paddingBottom: "2px",
  },
  ".cm-lp-h3": {
    fontSize: "1.1rem",
    fontWeight: "600",
    lineHeight: "1.4",
    paddingTop: "6px",
  },
  ".cm-lp-h4": {
    fontSize: "1rem",
    fontWeight: "600",
  },
  ".cm-lp-bold": {
    fontWeight: "700",
  },
  ".cm-lp-italic": {
    fontStyle: "italic",
  },
  ".cm-lp-code": {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    fontSize: "0.86em",
    backgroundColor: "var(--desk-surface-2)",
    padding: "1px 5px",
    borderRadius: "4px",
  },
  ".cm-lp-wikilink": {
    color: "var(--desk-accent)",
    textDecoration: "underline",
    textUnderlineOffset: "3px",
    cursor: "pointer",
  },
  ".cm-lp-wikilink-unresolved": {
    color: "var(--desk-muted, #6b7280)",
    textDecoration: "underline dashed",
    textUnderlineOffset: "3px",
    cursor: "pointer",
  },
  ".cm-lp-quote": {
    borderLeft: "3px solid var(--desk-accent)",
    paddingLeft: "12px",
    opacity: "0.9",
  },
  ".cm-lp-mark-hidden": {
    fontSize: "0.01px",
    opacity: "0",
    letterSpacing: "-0.5em",
  },
  ".cm-lp-dimmed": {
    opacity: "0.38",
    transition: "opacity 160ms ease",
  },
});

export type CodeMirrorEditorProps = {
  paneId: string;
  docKey: string;
  docTitle?: string;
  value: string;
  livePreview: boolean;
  focusDim: boolean;
  readOnly: boolean;
  placeholder?: string;
  wikiCandidates: readonly string[];
  citeCandidates?: readonly CiteCandidate[];
  customSnippets?: readonly LyceumSnippet[];
  onOpenSnippetManager?: () => void;
  onUploadImage?: (file: File) => Promise<string | null>;
  onInsertCitationFootnote?: (key: string, referenceLine: string) => void;
  isWikiLinkResolved?: (rawTarget: string) => boolean;
  wikiVersion?: number | string;
  onWikiLinkClick?: (rawTarget: string, opts: { split: boolean }) => void;
  onChange: (nextValue: string) => void;
  onSelectionAction?: (
    action: "explain" | "tighten" | "expand" | "quote" | "focus",
    selectionText: string,
    surrounding: string,
    options?: { playbookMode?: boolean },
  ) => void;
  onCommentSelection?: (anchor: MarginaliaAnchor) => void;
};

function tryExitEnclosingWikiLink(
  v: EditorView,
  lineFrom: number,
  lineText: string,
  offset: number,
  inFence: boolean,
  closeWiki: () => void,
): boolean {
  if (inFence) {
    return false;
  }
  const enclosing = findEnclosingWikiLink(lineText, offset);
  if (!enclosing) {
    return false;
  }
  if (enclosing.hasClosingBrackets) {
    v.dispatch({ selection: { anchor: lineFrom + enclosing.closeTo } });
  } else {
    const pos = lineFrom + enclosing.closeTo;
    v.dispatch({
      changes: { from: pos, to: pos, insert: "]]" },
      selection: { anchor: pos + 2 },
    });
  }
  closeWiki();
  return true;
}

export const CodeMirrorEditor = forwardRef<CodeMirrorEditorHandle, CodeMirrorEditorProps>(
  function CodeMirrorEditor(
    {
      paneId,
      docKey,
      docTitle = "Untitled",
      value,
      livePreview,
      focusDim,
      readOnly,
      placeholder = "Write in Markdown… (type / for blocks, [[ for wiki-links)",
      wikiCandidates,
      citeCandidates = [],
      customSnippets = [],
      onOpenSnippetManager,
      onUploadImage,
      onInsertCitationFootnote,
      isWikiLinkResolved,
      wikiVersion = 0,
      onWikiLinkClick,
      onChange,
      onSelectionAction,
      onCommentSelection,
    },
    ref,
  ) {
    const hostRef = useRef<HTMLDivElement>(null);
    const viewRef = useRef<EditorView | null>(null);
    const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
    const visualCompartment = useRef(new Compartment());
    const readOnlyCompartment = useRef(new Compartment());
    const onChangeRef = useRef(onChange);
    onChangeRef.current = onChange;
    const isWikiLinkResolvedRef = useRef(isWikiLinkResolved);
    isWikiLinkResolvedRef.current = isWikiLinkResolved;
    const onWikiLinkClickRef = useRef(onWikiLinkClick);
    onWikiLinkClickRef.current = onWikiLinkClick;
    const lastSelectionRef = useRef<{ from: number; to: number }>({ from: 0, to: 0 });
    const cacheKey = `${paneId}:${docKey}`;

    // Slash menu & Wiki autocomplete state
    const [slashOpen, setSlashOpen] = useState(false);
    const [slashQuery, setSlashQuery] = useState("");
    const [slashAnchorPos, setSlashAnchorPos] = useState<number | null>(null);
    const [slashIndex, setSlashIndex] = useState(0);

    const [wikiOpen, setWikiOpen] = useState(false);
    const [wikiQuery, setWikiQuery] = useState("");
    const [wikiAnchorPos, setWikiAnchorPos] = useState<number | null>(null);
    const [wikiIndex, setWikiIndex] = useState(0);

    const [citeOpen, setCiteOpen] = useState(false);
    const [selectionPlaybooksOpen, setSelectionPlaybooksOpen] = useState(false);
    const [citeQuery, setCiteQuery] = useState("");
    const [citeAnchorPos, setCiteAnchorPos] = useState<number | null>(null);
    const [citeIndex, setCiteIndex] = useState(0);
    const [citeMode, setCiteMode] = useState<CiteInsertMode>("footnote");
    const onInsertCitationFootnoteRef = useRef(onInsertCitationFootnote);
    onInsertCitationFootnoteRef.current = onInsertCitationFootnote;

    const [selectedText, setSelectedText] = useState("");

    const closeSlash = useCallback(() => {
      setSlashOpen(false);
      setSlashAnchorPos(null);
      setSlashQuery("");
    }, []);

    const closeWiki = useCallback(() => {
      setWikiOpen(false);
      setWikiAnchorPos(null);
      setWikiQuery("");
    }, []);

    const closeCite = useCallback(() => {
      setCiteOpen(false);
      setCiteAnchorPos(null);
      setCiteQuery("");
    }, []);

    useDismissLayer(`lyceum-slash-menu-${paneId}`, DISMISS_PRIORITY.boardOverlay, slashOpen, closeSlash);
    useDismissLayer(`lyceum-wiki-menu-${paneId}`, DISMISS_PRIORITY.boardOverlay, wikiOpen, closeWiki);
    useDismissLayer(`lyceum-cite-menu-${paneId}`, DISMISS_PRIORITY.boardOverlay, citeOpen, closeCite);

    const filteredCite = useMemo(() => {
      const q = citeQuery.trim().toLowerCase();
      const base =
        q.length === 0
          ? citeCandidates
          : citeCandidates.filter(
              (c) =>
                c.label.toLowerCase().includes(q) ||
                c.key.toLowerCase().includes(q) ||
                c.referenceLine.toLowerCase().includes(q) ||
                c.wikilink.toLowerCase().includes(q),
            );
      return base.slice(0, 12);
    }, [citeCandidates, citeQuery]);

    const allSlashItems = useMemo(
      () => mergeSlashMenuItems(SLASH_ITEMS, customSnippets),
      [customSnippets],
    );

    const filteredSlash = useMemo(() => {
      const q = slashQuery.trim().toLowerCase();
      return q.length === 0
        ? allSlashItems
        : allSlashItems.filter(
            (item) =>
              item.label.toLowerCase().includes(q) ||
              item.trigger.toLowerCase().includes(q) ||
              item.id.toLowerCase().includes(q),
          );
    }, [allSlashItems, slashQuery]);

    const onUploadImageRef = useRef(onUploadImage);
    onUploadImageRef.current = onUploadImage;
    const docTitleRef = useRef(docTitle);
    docTitleRef.current = docTitle;

    const filteredWiki = useMemo(() => {
      const q = wikiQuery.trim().toLowerCase();
      const list = q.length === 0
        ? wikiCandidates
        : wikiCandidates.filter((name) => name.toLowerCase().includes(q));
      return list.slice(0, 12);
    }, [wikiCandidates, wikiQuery]);

    const wikiCreateCandidate = useMemo(() => {
      const trimmed = wikiQuery.trim();
      if (!trimmed || trimmed.includes("#") || trimmed.includes("|")) {
        return null;
      }
      const lower = trimmed.toLowerCase();
      const hasExact = wikiCandidates.some((name) => name.toLowerCase() === lower);
      return hasExact ? null : trimmed;
    }, [wikiCandidates, wikiQuery]);

    const wikiOptions = useMemo(() => {
      const items: Array<{ kind: "match" | "create"; title: string }> = filteredWiki.map((name) => ({
        kind: "match",
        title: name,
      }));
      if (wikiCreateCandidate) {
        items.push({ kind: "create", title: wikiCreateCandidate });
      }
      return items;
    }, [filteredWiki, wikiCreateCandidate]);

    const keyStateRef = useRef({
      slashOpen: false,
      slashIndex: 0,
      filteredSlash: allSlashItems,
      wikiOpen: false,
      wikiIndex: 0,
      wikiOptions: [] as Array<{ kind: "match" | "create"; title: string }>,
      citeOpen: false,
      citeIndex: 0,
      filteredCite: [] as CiteCandidate[],
      applySlashItem: (_item: SlashMenuEntry) => {},
      applyWikiItem: (_title: string) => {},
      applyCiteItem: (_item: CiteCandidate) => {},
      closeSlash: () => {},
      closeWiki: () => {},
      closeCite: () => {},
    });

    const applyCiteItem = useCallback(
      (item: CiteCandidate) => {
        const view = viewRef.current;
        if (!view || citeAnchorPos === null) {
          closeCite();
          return;
        }
        const cursor = view.state.selection.main.head;
        const trailing = view.state.sliceDoc(cursor, Math.min(view.state.doc.length, cursor + 2));
        const replaceTo =
          citeMode === "wikilink"
            ? computeWikiReplacementEnd(trailing, cursor)
            : cursor;
        let insertText = `[^${item.key}]`;
        if (citeMode === "wikilink") {
          insertText = item.wikilink;
        } else if (citeMode === "quote") {
          const quoteBody = (item.quoteText.trim() || item.label)
            .split(/\r?\n/)
            .map((ln) => `> ${ln}`)
            .join("\n");
          insertText = `${quoteBody}\n> — ${item.label} [^${item.key}]\n`;
        }
        view.dispatch({
          changes: { from: citeAnchorPos, to: replaceTo, insert: insertText },
          selection: { anchor: citeAnchorPos + insertText.length },
        });
        if (citeMode !== "wikilink") {
          onInsertCitationFootnoteRef.current?.(item.key, item.referenceLine);
        }
        closeCite();
        view.focus();
      },
      [citeAnchorPos, citeMode, closeCite],
    );

    const applySlashItem = useCallback(
      (item: SlashMenuEntry) => {
        const view = viewRef.current;
        if (!view || slashAnchorPos === null) {
          closeSlash();
          return;
        }
        if (item.id === "cite") {
          setCiteAnchorPos(slashAnchorPos);
          setCiteQuery("");
          setCiteIndex(0);
          setCiteMode("footnote");
          setCiteOpen(true);
          closeSlash();
          view.focus();
          return;
        }
        const cursor = view.state.selection.main.head;
        let insertText = item.snippet;
        let nextCaret = slashAnchorPos + insertText.length;
        if (item.custom) {
          const { date, time } = formatLocalDateParts();
          const expanded = expandTemplateTokens(item.snippet, {
            title: docTitleRef.current,
            date,
            time,
          });
          insertText = expanded.text;
          nextCaret =
            expanded.cursorOffset !== null
              ? slashAnchorPos + expanded.cursorOffset
              : slashAnchorPos + insertText.length;
        }
        view.dispatch({
          changes: { from: slashAnchorPos, to: cursor, insert: insertText },
          selection: { anchor: nextCaret },
        });
        closeSlash();
        view.focus();
      },
      [slashAnchorPos, closeSlash],
    );

    const applyWikiItem = useCallback(
      (title: string) => {
        const view = viewRef.current;
        if (!view || wikiAnchorPos === null) {
          closeWiki();
          return;
        }
        const cursor = view.state.selection.main.head;
        const trailing = view.state.sliceDoc(cursor, Math.min(view.state.doc.length, cursor + 2));
        const replaceTo = computeWikiReplacementEnd(trailing, cursor);
        const insert = `[[${title}]]`;
        view.dispatch({
          changes: { from: wikiAnchorPos, to: replaceTo, insert },
          selection: { anchor: wikiAnchorPos + insert.length },
        });
        closeWiki();
        view.focus();
      },
      [wikiAnchorPos, closeWiki],
    );

    keyStateRef.current = {
      slashOpen,
      slashIndex,
      filteredSlash,
      wikiOpen,
      wikiIndex,
      wikiOptions,
      citeOpen,
      citeIndex,
      filteredCite,
      applySlashItem,
      applyWikiItem,
      applyCiteItem,
      closeSlash,
      closeWiki,
      closeCite,
    };

    // Mount / swap EditorView per (paneId, docKey)
    useEffect(() => {
      const parent = hostRef.current;
      if (!parent) {
        return;
      }

      const stateCache = stateCacheRef.current;
      const cached = stateCache.get(cacheKey);
      const getResolvedFn = () => isWikiLinkResolvedRef.current;
      const extensions: Extension[] = [
        history(),
        markdown(),
        EditorView.lineWrapping,
        baseTheme,
        cmPlaceholder(placeholder),
        visualCompartment.current.of(makeLivePreviewPlugin(livePreview, focusDim, getResolvedFn)),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        Prec.high(
          keymap.of([
            {
              key: "ArrowDown",
              run: () => {
                const ks = keyStateRef.current;
                if (ks.citeOpen && ks.filteredCite.length > 0) {
                  setCiteIndex((i) => (i + 1) % ks.filteredCite.length);
                  return true;
                }
                if (ks.slashOpen && ks.filteredSlash.length > 0) {
                  setSlashIndex((i) => (i + 1) % ks.filteredSlash.length);
                  return true;
                }
                if (ks.wikiOpen && ks.wikiOptions.length > 0) {
                  setWikiIndex((i) => (i + 1) % ks.wikiOptions.length);
                  return true;
                }
                return false;
              },
            },
            {
              key: "ArrowUp",
              run: () => {
                const ks = keyStateRef.current;
                if (ks.citeOpen && ks.filteredCite.length > 0) {
                  setCiteIndex((i) => (i - 1 + ks.filteredCite.length) % ks.filteredCite.length);
                  return true;
                }
                if (ks.slashOpen && ks.filteredSlash.length > 0) {
                  setSlashIndex((i) => (i - 1 + ks.filteredSlash.length) % ks.filteredSlash.length);
                  return true;
                }
                if (ks.wikiOpen && ks.wikiOptions.length > 0) {
                  setWikiIndex((i) => (i - 1 + ks.wikiOptions.length) % ks.wikiOptions.length);
                  return true;
                }
                return false;
              },
            },
            {
              key: "Escape",
              run: () => {
                const ks = keyStateRef.current;
                if (ks.citeOpen) {
                  ks.closeCite();
                  return true;
                }
                if (ks.slashOpen) {
                  ks.closeSlash();
                  return true;
                }
                if (ks.wikiOpen) {
                  ks.closeWiki();
                  return true;
                }
                return false;
              },
            },
            {
              key: "Enter",
              run: (v) => {
                const ks = keyStateRef.current;
                if (ks.citeOpen && ks.filteredCite.length > 0) {
                  const opt = ks.filteredCite[ks.citeIndex] ?? ks.filteredCite[0];
                  if (opt) {
                    ks.applyCiteItem(opt);
                    return true;
                  }
                }
                if (ks.slashOpen && ks.filteredSlash.length > 0) {
                  const item = ks.filteredSlash[ks.slashIndex] ?? ks.filteredSlash[0];
                  if (item) {
                    ks.applySlashItem(item);
                    return true;
                  }
                }
                if (ks.wikiOpen && ks.wikiOptions.length > 0) {
                  const opt = ks.wikiOptions[ks.wikiIndex] ?? ks.wikiOptions[0];
                  if (opt) {
                    ks.applyWikiItem(opt.title);
                    return true;
                  }
                }
                const sel = v.state.selection.main;
                if (v.state.readOnly || sel.from !== sel.to) {
                  return false;
                }
                const line = v.state.doc.lineAt(sel.head);
                const offset = sel.head - line.from;
                const inFence = computeFencedLines(v, line.number).has(line.number);
                if (tryExitEnclosingWikiLink(v, line.from, line.text, offset, inFence, ks.closeWiki)) {
                  return true;
                }
                const smart = planSmartEnter(line.from, line.text, offset, inFence);
                if (smart) {
                  v.dispatch({
                    changes: { from: smart.from, to: smart.to, insert: smart.insert },
                    selection: { anchor: smart.from + smart.insert.length },
                  });
                  return true;
                }
                return false;
              },
            },
            {
              key: "Tab",
              run: (v) => {
                const ks = keyStateRef.current;
                if (ks.citeOpen && ks.filteredCite.length > 0) {
                  const opt = ks.filteredCite[ks.citeIndex] ?? ks.filteredCite[0];
                  if (opt) {
                    ks.applyCiteItem(opt);
                    return true;
                  }
                }
                if (ks.slashOpen && ks.filteredSlash.length > 0) {
                  const item = ks.filteredSlash[ks.slashIndex] ?? ks.filteredSlash[0];
                  if (item) {
                    ks.applySlashItem(item);
                    return true;
                  }
                }
                if (ks.wikiOpen && ks.wikiOptions.length > 0) {
                  const opt = ks.wikiOptions[ks.wikiIndex] ?? ks.wikiOptions[0];
                  if (opt) {
                    ks.applyWikiItem(opt.title);
                    return true;
                  }
                }
                if (v.state.readOnly) {
                  return false;
                }
                const sel = v.state.selection.main;
                if (sel.from === sel.to) {
                  const line = v.state.doc.lineAt(sel.head);
                  const inFence = computeFencedLines(v, line.number).has(line.number);
                  if (
                    tryExitEnclosingWikiLink(
                      v,
                      line.from,
                      line.text,
                      sel.head - line.from,
                      inFence,
                      ks.closeWiki,
                    )
                  ) {
                    return true;
                  }
                }
                const startLine = v.state.doc.lineAt(sel.from).number;
                const endLine = v.state.doc.lineAt(sel.to).number;
                const lines: Array<{ from: number; text: string }> = [];
                for (let n = startLine; n <= endLine; n += 1) {
                  const ln = v.state.doc.line(n);
                  lines.push({ from: ln.from, text: ln.text });
                }
                const changes = planListIndentChanges(lines, "indent");
                if (changes && changes.length > 0) {
                  v.dispatch({ changes });
                  return true;
                }
                return false;
              },
            },
            {
              key: "Shift-Tab",
              run: (v) => {
                if (v.state.readOnly) return false;
                const sel = v.state.selection.main;
                const startLine = v.state.doc.lineAt(sel.from).number;
                const endLine = v.state.doc.lineAt(sel.to).number;
                const lines: Array<{ from: number; text: string }> = [];
                for (let n = startLine; n <= endLine; n += 1) {
                  const ln = v.state.doc.line(n);
                  lines.push({ from: ln.from, text: ln.text });
                }
                const changes = planListIndentChanges(lines, "outdent");
                if (changes && changes.length > 0) {
                  v.dispatch({ changes });
                  return true;
                }
                return false;
              },
            },
            {
              key: "Backspace",
              run: (v) => {
                if (v.state.readOnly) return false;
                const sel = v.state.selection.main;
                if (sel.from !== sel.to || sel.from === 0 || sel.from >= v.state.doc.length) {
                  return false;
                }
                const line = v.state.doc.lineAt(sel.from);
                const offset = sel.from - line.from;
                const inFence = computeFencedLines(v, line.number).has(line.number);
                if (inFence) {
                  return false;
                }
                const prevChar = line.text[offset - 1] ?? "";
                const nextChar = line.text[offset] ?? "";
                // For an empty backtick pair (`|`), check inline-code state strictly BEFORE the opening tick
                const inInlineCode =
                  prevChar === "`" && nextChar === "`"
                    ? isInsideInlineBackticks(line.text, Math.max(0, offset - 1))
                    : isInsideInlineBackticks(line.text, offset);
                if (inInlineCode) {
                  return false;
                }
                if (shouldBackspaceDeletePair(prevChar, nextChar)) {
                  v.dispatch({
                    changes: { from: sel.from - 1, to: sel.from + 1, insert: "" },
                    selection: { anchor: sel.from - 1 },
                  });
                  return true;
                }
                return false;
              },
            },
          ]),
        ),
        keymap.of([
          { key: "Mod-b", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "**", "**")) },
          { key: "Mod-i", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "*", "*")) },
          { key: "Mod-k", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "[", "](https://)")) },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.inputHandler.of((view, from, to, text) => {
          if (view.state.readOnly || text.length !== 1) {
            return false;
          }
          const line = view.state.doc.lineAt(from);
          const inFence = computeFencedLines(view, line.number).has(line.number);
          const inInlineCode = isInsideInlineBackticks(line.text, from - line.from);

          // Wrap selected text when typing an opener or symmetric delimiter
          if (from !== to) {
            const pairMap: Readonly<Record<string, [string, string]>> = {
              "[": ["[", "]"],
              "(": ["(", ")"],
              "*": ["*", "*"],
              "_": ["_", "_"],
              "`": ["`", "`"],
              '"': ['"', '"'],
            };
            const pair = pairMap[text];
            if (pair && !inFence) {
              const selected = view.state.sliceDoc(from, to);
              const [open, close] = pair;
              view.dispatch({
                changes: { from, to, insert: `${open}${selected}${close}` },
                selection: { anchor: from + open.length, head: to + open.length },
              });
              return true;
            }
            return false;
          }

          const plan = planMarkdownAutoPair(line.text, from - line.from, text, inFence, inInlineCode);
          if (!plan) {
            return false;
          }
          if (plan.skipOnly) {
            view.dispatch({ selection: { anchor: from + plan.cursorOffset } });
            return true;
          }
          view.dispatch({
            changes: { from, to, insert: plan.insert },
            selection: { anchor: from + plan.cursorOffset },
          });
          return true;
        }),
        EditorView.domEventHandlers({
          mousedown(event, view) {
            const clickHandler = onWikiLinkClickRef.current;
            if (!clickHandler || event.button !== 0) {
              return false;
            }
            const targetEl = event.target instanceof HTMLElement ? event.target : null;
            const span = targetEl?.closest("[data-wikilink-target]");
            const attrTarget = span?.getAttribute("data-wikilink-target");
            if (attrTarget) {
              event.preventDefault();
              clickHandler(attrTarget, { split: event.ctrlKey || event.metaKey });
              return true;
            }
            // Cursor-line wikilink Ctrl/Cmd+Click via posAtCoords
            if (event.ctrlKey || event.metaKey) {
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos !== null) {
                const line = view.state.doc.lineAt(pos);
                const inFence = computeFencedLines(view, line.number).has(line.number);
                if (!inFence) {
                  const enclosing = findEnclosingWikiLink(line.text, pos - line.from);
                  if (enclosing && enclosing.innerText.trim().length > 0) {
                    event.preventDefault();
                    clickHandler(enclosing.innerText, { split: true });
                    return true;
                  }
                }
              }
            }
            return false;
          },
          paste(event, view) {
            if (view.state.readOnly) {
              return false;
            }
            const uploader = onUploadImageRef.current;
            const imageItem = Array.from(event.clipboardData?.items ?? []).find((it) =>
              it.type.startsWith("image/"),
            );
            if (imageItem && uploader) {
              const file = imageItem.getAsFile();
              if (file) {
                event.preventDefault();
                void uploader(file).then((relPath) => {
                  if (!relPath || viewRef.current !== view) return;
                  const pos = view.state.selection.main.head;
                  const md = `![image](${relPath})`;
                  view.dispatch({
                    changes: { from: pos, to: pos, insert: md },
                    selection: { anchor: pos + md.length },
                  });
                });
                return true;
              }
            }
            const pasted = event.clipboardData?.getData("text/plain")?.trim() ?? "";
            const { from, to } = view.state.selection.main;
            if (from !== to && /^https?:\/\/\S+$/i.test(pasted)) {
              event.preventDefault();
              const sel = view.state.sliceDoc(from, to);
              const md = `[${sel}](${pasted})`;
              view.dispatch({
                changes: { from, to, insert: md },
                selection: { anchor: from + md.length },
              });
              return true;
            }
            return false;
          },
          drop(event, view) {
            const uploader = onUploadImageRef.current;
            const file = Array.from(event.dataTransfer?.files ?? []).find(
              (f) => f.type.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(f.name),
            );
            if (!file || !uploader) {
              return false;
            }
            event.preventDefault();
            const pos =
              view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
              view.state.selection.main.head;
            void uploader(file).then((relPath) => {
              if (!relPath || viewRef.current !== view) return;
              const safePos = Math.min(pos, view.state.doc.length);
              const md = `![image](${relPath})`;
              view.dispatch({
                changes: { from: safePos, to: safePos, insert: md },
                selection: { anchor: safePos + md.length },
              });
            });
            return true;
          },
        }),
        EditorView.updateListener.of((update) => {
          const sel = update.state.selection.main;
          lastSelectionRef.current = { from: sel.from, to: sel.to };

          if (update.selectionSet || update.docChanged) {
            const textSel = sel.from !== sel.to ? update.state.sliceDoc(sel.from, sel.to).trim() : "";
            setSelectedText(textSel);
          }

          if (update.docChanged) {
            const nextDoc = update.state.doc.toString();
            onChangeRef.current(nextDoc);
          }

          if ((update.docChanged || update.selectionSet) && !update.state.readOnly) {
            const line = update.state.doc.lineAt(sel.head);
            const offsetInLine = sel.head - line.from;
            const beforeCursor = line.text.slice(0, offsetInLine);
            const inFence = computeFencedLines(update.view, line.number).has(line.number);
            const inInlineCode = isInsideInlineBackticks(line.text, offsetInLine);

            // Detect [[book: / [[fp: typed citation autocomplete before generic [[wiki]]
            const citePrefixMatch =
              !inFence && !inInlineCode ? /\[\[(book|fp):([^[\]]*)$/i.exec(beforeCursor) : null;
            if (citePrefixMatch && (update.docChanged || keyStateRef.current.citeOpen)) {
              setCiteOpen(true);
              setCiteMode("wikilink");
              setCiteQuery(`${citePrefixMatch[1]}:${citePrefixMatch[2] ?? ""}`);
              setCiteAnchorPos(line.from + citePrefixMatch.index);
              setCiteIndex(0);
              setWikiOpen(false);
              setSlashOpen(false);
              return;
            }

            // Close wiki popover if caret moved outside [[... or into #heading / |alias or docChanged=false on closed link
            const wikiMatch =
              !inFence && !inInlineCode ? /\[\[([^[\]#|]*)$/.exec(beforeCursor) : null;
            const afterCursor = line.text.slice(offsetInLine);
            const isAlreadyClosedAfter =
              !update.docChanged &&
              wikiMatch !== null &&
              /^[^[\]]*\]\]/.test(afterCursor) &&
              (wikiMatch[1] ?? "").length > 0;
            if (wikiMatch && !isAlreadyClosedAfter && (update.docChanged || keyStateRef.current.wikiOpen)) {
              setWikiOpen(true);
              setWikiQuery(wikiMatch[1] ?? "");
              setWikiAnchorPos(line.from + wikiMatch.index);
              setWikiIndex(0);
              setSlashOpen(false);
            } else {
              setWikiOpen(false);
              if (update.docChanged) {
                const slashMatch = !inFence ? /(?:^|\s)\/([a-z0-9-]*)$/i.exec(beforeCursor) : null;
                if (slashMatch) {
                  const slashOffset = beforeCursor.lastIndexOf("/");
                  setSlashOpen(true);
                  setSlashQuery(slashMatch[1] ?? "");
                  setSlashAnchorPos(line.from + slashOffset);
                  setSlashIndex(0);
                } else {
                  setSlashOpen(false);
                }
              } else {
                setSlashOpen(false);
              }
            }
          }
        }),
      ];

      let initialState: EditorState;
      if (cached && cached.doc.toString() === value) {
        initialState = cached;
      } else {
        initialState = EditorState.create({ doc: value, extensions });
      }

      const view = new EditorView({ state: initialState, parent });
      viewRef.current = view;

      // Apply current compartment settings in case cached state had older mode
      view.dispatch({
        effects: [
          visualCompartment.current.reconfigure(
            makeLivePreviewPlugin(livePreview, focusDim, () => isWikiLinkResolvedRef.current),
          ),
          readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
        ],
      });

      return () => {
        cacheEditorState(stateCache, cacheKey, view.state);
        view.destroy();
        viewRef.current = null;
      };
      // Intentionally keyed on cacheKey so tab/pane switches swap EditorState cleanly
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cacheKey]);

    // Reconfigure Live Preview / Focus Dim / wikilink resolution without wiping undo stack
    useEffect(() => {
      const view = viewRef.current;
      if (!view) {
        return;
      }
      view.dispatch({
        effects: [
          visualCompartment.current.reconfigure(
            makeLivePreviewPlugin(livePreview, focusDim, () => isWikiLinkResolvedRef.current),
          ),
          readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
        ],
      });
    }, [livePreview, focusDim, readOnly, wikiVersion]);

    // Sync external value updates (e.g., shared doc edited in another pane or MCP/snapshot applied)
    useEffect(() => {
      const view = viewRef.current;
      if (!view) {
        return;
      }
      const current = view.state.doc.toString();
      if (current !== value) {
        view.dispatch({
          changes: { from: 0, to: current.length, insert: value },
        });
      }
    }, [value]);

    const getSelectionDetails = useCallback(() => {
      const view = viewRef.current;
      if (!view) {
        return { text: "", surrounding: "" };
      }
      const { from, to } = lastSelectionRef.current;
      const safeFrom = Math.min(from, view.state.doc.length);
      const safeTo = Math.min(to, view.state.doc.length);
      const text = safeFrom !== safeTo ? view.state.sliceDoc(safeFrom, safeTo).trim() : "";
      const line = view.state.doc.lineAt(safeFrom);
      const ctxStart = Math.max(0, line.from - 240);
      const ctxEnd = Math.min(view.state.doc.length, line.to + 240);
      const surrounding = view.state.sliceDoc(ctxStart, ctxEnd).trim();
      return { text, surrounding };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        insertAtCursor(text: string) {
          const view = viewRef.current;
          if (!view || view.state.readOnly) {
            return;
          }
          const pos = Math.min(lastSelectionRef.current.to, view.state.doc.length);
          view.dispatch({
            changes: { from: pos, to: pos, insert: text },
            selection: { anchor: pos + text.length },
          });
          view.focus();
        },
        replaceSelection(text: string) {
          const view = viewRef.current;
          if (!view || view.state.readOnly) {
            return;
          }
          const from = Math.min(lastSelectionRef.current.from, view.state.doc.length);
          const to = Math.min(lastSelectionRef.current.to, view.state.doc.length);
          view.dispatch({
            changes: { from, to, insert: text },
            selection: { anchor: from + text.length },
          });
          view.focus();
        },
        scrollToLine(lineNumber: number) {
          const view = viewRef.current;
          if (!view) {
            return;
          }
          const clamped = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
          const line = view.state.doc.line(clamped);
          view.dispatch({
            selection: { anchor: line.from },
            effects: EditorView.scrollIntoView(line.from, { y: "center" }),
          });
          view.focus();
        },
        selectRange(from: number, to: number) {
          const view = viewRef.current;
          if (!view) return;
          const max = view.state.doc.length;
          const anchor = Math.max(0, Math.min(max, from));
          const head = Math.max(0, Math.min(max, to));
          view.dispatch({
            selection: { anchor, head },
            effects: EditorView.scrollIntoView(anchor, { y: "center" }),
          });
          view.focus();
        },
        getSelection: getSelectionDetails,
        focus() {
          viewRef.current?.focus();
        },
      }),
      [getSelectionDetails],
    );

    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Floating Selection Action Bar */}
        {selectedText.length > 0 && onSelectionAction ? (
          <div
            className="absolute right-4 top-2 z-20 flex flex-wrap items-center gap-1 rounded-[var(--desk-radius)] border border-border bg-popover px-2 py-1 text-[11px] shadow-md"
            role="toolbar"
            aria-label="Selection actions"
          >
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const { text, surrounding } = getSelectionDetails();
                onSelectionAction("explain", text, surrounding);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
            >
              <Bot size={11} aria-hidden="true" />
              Explain
            </button>
            {!readOnly ? (
              <>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const { text, surrounding } = getSelectionDetails();
                    onSelectionAction("tighten", text, surrounding);
                  }}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
                >
                  <Sparkles size={11} aria-hidden="true" />
                  Tighten
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const { text, surrounding } = getSelectionDetails();
                    onSelectionAction("expand", text, surrounding);
                  }}
                  className="rounded px-1.5 py-0.5 hover:bg-accent"
                >
                  Expand
                </button>
              </>
            ) : null}
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const { text, surrounding } = getSelectionDetails();
                onSelectionAction("quote", text, surrounding);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
            >
              <Quote size={11} aria-hidden="true" />
              Quote
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const { text, surrounding } = getSelectionDetails();
                onSelectionAction("focus", text, surrounding);
              }}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
            >
              <CheckSquare size={11} aria-hidden="true" />
              To Focus
            </button>
            {onCommentSelection ? (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const view = viewRef.current;
                  if (!view) return;
                  const sel = view.state.selection.main;
                  const anchor = buildMarginaliaAnchor(view.state.doc.toString(), sel.from, sel.to);
                  if (anchor) onCommentSelection(anchor);
                }}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
              >
                <MessageSquarePlus size={11} aria-hidden="true" />
                Comment
              </button>
            ) : null}
            <div className="relative">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setSelectionPlaybooksOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-accent"
              >
                <Sparkles size={11} aria-hidden="true" />
                Playbooks
              </button>
              {selectionPlaybooksOpen ? (
                <div
                  role="menu"
                  aria-label="Writing Playbooks for selection"
                  className="absolute right-0 top-6 z-40 w-48 rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-[11px] shadow-lg"
                >
                  {BUILTIN_AGENT_PLAYBOOKS.filter((p) => p.isWritingPlaybook === true).map((pb) => (
                    <button
                      key={pb.id}
                      type="button"
                      role="menuitem"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setSelectionPlaybooksOpen(false);
                        const { text, surrounding } = getSelectionDetails();
                        onSelectionAction("explain", renderPlaybookPrompt(pb, text), surrounding, {
                          playbookMode: true,
                        });
                      }}
                      className="flex w-full rounded px-2 py-1 text-left hover:bg-accent"
                    >
                      {pb.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Slash Command Menu */}
        {slashOpen && (filteredSlash.length > 0 || onOpenSnippetManager) ? (
          <div
            className="absolute bottom-4 left-4 z-30 w-60 rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-xs shadow-md"
            role="listbox"
            aria-label="Slash commands"
          >
            <div className="max-h-56 overflow-y-auto">
              {filteredSlash.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={idx === slashIndex}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applySlashItem(item)}
                  className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left ${
                    idx === slashIndex ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/50"
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                  {item.custom ? (
                    <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                      /{item.trigger}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
            {onOpenSnippetManager ? (
              <div className="mt-1 border-t border-border pt-1">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    closeSlash();
                    onOpenSnippetManager();
                  }}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] font-medium text-primary hover:bg-accent/60"
                >
                  <span>Manage Snippets…</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Citation / [[book: / [[fp: Autocomplete */}
        {citeOpen ? (
          <div
            className="absolute bottom-4 left-4 z-30 w-80 max-w-[92vw] rounded-[var(--desk-radius)] border border-border bg-popover p-1.5 text-xs shadow-md"
            role="listbox"
            aria-label="Citation suggestions"
          >
            <div className="mb-1 flex items-center justify-between gap-1 border-b border-border pb-1 text-[10px]">
              <span className="font-semibold text-foreground">Cite Source</span>
              <div className="flex items-center gap-0.5">
                {(
                  [
                    { id: "footnote", label: "[^key]" },
                    { id: "quote", label: "Quote" },
                    { id: "wikilink", label: "[[link]]" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setCiteMode(m.id)}
                    className={`rounded px-1.5 py-0.5 ${
                      citeMode === m.id
                        ? "bg-accent font-medium text-accent-foreground"
                        : "text-muted-foreground hover:bg-accent/40"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            {filteredCite.length === 0 ? (
              <p className="px-2 py-2 text-[11px] text-muted-foreground">
                No matching books, sources, or OKF holdings.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto">
                {filteredCite.map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    role="option"
                    aria-selected={idx === citeIndex}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => applyCiteItem(opt)}
                    className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left ${
                      idx === citeIndex
                        ? "bg-accent font-medium text-accent-foreground"
                        : "hover:bg-accent/50"
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    <span className="shrink-0 rounded border border-border px-1 py-0 text-[9px] uppercase text-muted-foreground">
                      {opt.kind}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Wiki-Link Autocomplete */}
        {wikiOpen && wikiOptions.length > 0 ? (
          <div
            className="absolute bottom-4 left-4 z-30 max-h-52 w-64 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-xs shadow-md"
            role="listbox"
            aria-label="Wiki-link suggestions"
          >
            {wikiOptions.map((opt, idx) => (
              <button
                key={`${opt.kind}:${opt.title}`}
                type="button"
                role="option"
                aria-selected={idx === wikiIndex}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyWikiItem(opt.title)}
                className={`flex w-full truncate rounded px-2 py-1 text-left ${
                  idx === wikiIndex ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/50"
                }`}
              >
                {opt.kind === "create" ? `Create "[[${opt.title}]]"` : `[[${opt.title}]]`}
              </button>
            ))}
          </div>
        ) : null}

        <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden" />
      </div>
    );
  },
);
