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
import { Compartment, EditorState, RangeSetBuilder, type Extension } from "@codemirror/state";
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
import { Bot, CheckSquare, Quote, Sparkles } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export type CodeMirrorEditorHandle = {
  insertAtCursor: (text: string) => void;
  replaceSelection: (text: string) => void;
  scrollToLine: (lineNumber: number) => void;
  getSelection: () => { text: string; surrounding: string };
  focus: () => void;
};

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
  const limit = Math.max(0, Math.min(offsetInLine, lineText.length));
  let openTickCount = 0;
  let i = 0;
  while (i < limit) {
    if (lineText[i] === "\\") {
      i += 2;
      continue;
    }
    if (lineText[i] === "`") {
      let run = 0;
      while (i < limit && lineText[i] === "`") {
        run += 1;
        i += 1;
      }
      if (openTickCount === 0) {
        openTickCount = run;
      } else if (run === openTickCount) {
        openTickCount = 0;
      }
      continue;
    }
    i += 1;
  }
  return openTickCount > 0;
}

/**
 * Computes auto-paired insertion for typing `[` at `offsetInLine`.
 * - Skips inside fenced code blocks and inline backticks.
 * - First `[` inserts `[]` (`[|]`); second `[` inside `[|]` inserts `[]` (`[[|]]`).
 * - Skips triple-pairing when already immediately preceded by `[[`.
 */
export function planBracketAutoPair(
  lineText: string,
  offsetInLine: number,
  inFence: boolean,
): { insert: string; cursorOffset: number } | null {
  if (inFence || isInsideInlineBackticks(lineText, offsetInLine)) {
    return null;
  }
  if (offsetInLine >= 2 && lineText.slice(offsetInLine - 2, offsetInLine) === "[[") {
    return null;
  }
  return { insert: "[]", cursorOffset: 1 };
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

function buildLivePreviewDecorations(view: EditorView, livePreview: boolean, focusDim: boolean): DecorationSet {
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
            { re: /\[\[([^[\]\n]+)\]\]/g, cls: "cm-lp-wikilink", markLen: 2 },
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

function makeLivePreviewPlugin(livePreview: boolean, focusDim: boolean): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildLivePreviewDecorations(view, livePreview, focusDim);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildLivePreviewDecorations(update.view, livePreview, focusDim);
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
    lineHeight: "1.7",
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
  value: string;
  livePreview: boolean;
  focusDim: boolean;
  readOnly: boolean;
  placeholder?: string;
  wikiCandidates: readonly string[];
  onChange: (nextValue: string) => void;
  onSelectionAction?: (
    action: "explain" | "tighten" | "expand" | "quote" | "focus",
    selectionText: string,
    surrounding: string,
  ) => void;
};

export const CodeMirrorEditor = forwardRef<CodeMirrorEditorHandle, CodeMirrorEditorProps>(
  function CodeMirrorEditor(
    {
      paneId,
      docKey,
      value,
      livePreview,
      focusDim,
      readOnly,
      placeholder = "Write in Markdown… (type / for blocks, [[ for wiki-links)",
      wikiCandidates,
      onChange,
      onSelectionAction,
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

    useDismissLayer(`lyceum-slash-menu-${paneId}`, DISMISS_PRIORITY.boardOverlay, slashOpen, closeSlash);
    useDismissLayer(`lyceum-wiki-menu-${paneId}`, DISMISS_PRIORITY.boardOverlay, wikiOpen, closeWiki);

    const filteredSlash = useMemo(() => {
      const q = slashQuery.trim().toLowerCase();
      return q.length === 0
        ? SLASH_ITEMS
        : SLASH_ITEMS.filter((item) => item.label.toLowerCase().includes(q));
    }, [slashQuery]);

    const filteredWiki = useMemo(() => {
      const q = wikiQuery.trim().toLowerCase();
      const list = q.length === 0
        ? wikiCandidates
        : wikiCandidates.filter((name) => name.toLowerCase().includes(q));
      return list.slice(0, 12);
    }, [wikiCandidates, wikiQuery]);

    const applySlashItem = useCallback(
      (item: SlashItem) => {
        const view = viewRef.current;
        if (!view || slashAnchorPos === null) {
          closeSlash();
          return;
        }
        const cursor = view.state.selection.main.head;
        view.dispatch({
          changes: { from: slashAnchorPos, to: cursor, insert: item.snippet },
          selection: { anchor: slashAnchorPos + item.snippet.length },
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

    // Mount / swap EditorView per (paneId, docKey)
    useEffect(() => {
      const parent = hostRef.current;
      if (!parent) {
        return;
      }

      const stateCache = stateCacheRef.current;
      const cached = stateCache.get(cacheKey);
      const extensions: Extension[] = [
        history(),
        markdown(),
        EditorView.lineWrapping,
        baseTheme,
        cmPlaceholder(placeholder),
        visualCompartment.current.of(makeLivePreviewPlugin(livePreview, focusDim)),
        readOnlyCompartment.current.of(EditorState.readOnly.of(readOnly)),
        keymap.of([
          { key: "Mod-b", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "**", "**")) },
          { key: "Mod-i", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "*", "*")) },
          { key: "Mod-k", run: (v) => (v.state.readOnly ? false : wrapSelection(v, "[", "](https://)")) },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
        ]),
        EditorView.inputHandler.of((view, from, to, text) => {
          if (view.state.readOnly || text !== "[" || from !== to) {
            return false;
          }
          const line = view.state.doc.lineAt(from);
          const inFence = computeFencedLines(view, line.number).has(line.number);
          const plan = planBracketAutoPair(line.text, from - line.from, inFence);
          if (!plan) {
            return false;
          }
          view.dispatch({
            changes: { from, to, insert: plan.insert },
            selection: { anchor: from + plan.cursorOffset },
          });
          return true;
        }),
        EditorView.domEventHandlers({
          paste(event, view) {
            if (view.state.readOnly) {
              return false;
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

            if (!update.state.readOnly) {
              const line = update.state.doc.lineAt(sel.head);
              const offsetInLine = sel.head - line.from;
              const beforeCursor = line.text.slice(0, offsetInLine);
              const inFence = computeFencedLines(update.view, line.number).has(line.number);
              const inInlineCode = isInsideInlineBackticks(line.text, offsetInLine);

              const wikiMatch =
                !inFence && !inInlineCode ? /\[\[([^[\]]*)$/.exec(beforeCursor) : null;
              if (wikiMatch) {
                setWikiOpen(true);
                setWikiQuery(wikiMatch[1] ?? "");
                setWikiAnchorPos(line.from + wikiMatch.index);
                setWikiIndex(0);
                setSlashOpen(false);
              } else {
                setWikiOpen(false);
                const slashMatch = !inFence ? /(?:^|\s)\/([a-z0-9]*)$/i.exec(beforeCursor) : null;
                if (slashMatch) {
                  const slashOffset = beforeCursor.lastIndexOf("/");
                  setSlashOpen(true);
                  setSlashQuery(slashMatch[1] ?? "");
                  setSlashAnchorPos(line.from + slashOffset);
                  setSlashIndex(0);
                } else {
                  setSlashOpen(false);
                }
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
          visualCompartment.current.reconfigure(makeLivePreviewPlugin(livePreview, focusDim)),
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

    // Reconfigure Live Preview / Focus Dim without wiping undo stack
    useEffect(() => {
      const view = viewRef.current;
      if (!view) {
        return;
      }
      view.dispatch({
        effects: [
          visualCompartment.current.reconfigure(makeLivePreviewPlugin(livePreview, focusDim)),
          readOnlyCompartment.current.reconfigure(EditorState.readOnly.of(readOnly)),
        ],
      });
    }, [livePreview, focusDim, readOnly]);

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
        getSelection: getSelectionDetails,
        focus() {
          viewRef.current?.focus();
        },
      }),
      [getSelectionDetails],
    );

    return (
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        onKeyDown={(event) => {
          if (slashOpen && filteredSlash.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setSlashIndex((i) => (i + 1) % filteredSlash.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setSlashIndex((i) => (i - 1 + filteredSlash.length) % filteredSlash.length);
            } else if (event.key === "Enter") {
              const item = filteredSlash[slashIndex];
              if (item) {
                event.preventDefault();
                applySlashItem(item);
              }
            }
          } else if (wikiOpen && filteredWiki.length > 0) {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setWikiIndex((i) => (i + 1) % filteredWiki.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setWikiIndex((i) => (i - 1 + filteredWiki.length) % filteredWiki.length);
            } else if (event.key === "Enter") {
              const target = filteredWiki[wikiIndex];
              if (target) {
                event.preventDefault();
                applyWikiItem(target);
              }
            }
          }
        }}
      >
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
          </div>
        ) : null}

        {/* Slash Command Menu */}
        {slashOpen && filteredSlash.length > 0 ? (
          <div
            className="absolute bottom-4 left-4 z-30 w-56 rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-xs shadow-md"
            role="listbox"
            aria-label="Slash commands"
          >
            {filteredSlash.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === slashIndex}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applySlashItem(item)}
                className={`flex w-full items-center justify-between rounded px-2 py-1 text-left ${
                  idx === slashIndex ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/50"
                }`}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        ) : null}

        {/* Wiki-Link Autocomplete */}
        {wikiOpen && filteredWiki.length > 0 ? (
          <div
            className="absolute bottom-4 left-4 z-30 max-h-52 w-64 overflow-y-auto rounded-[var(--desk-radius)] border border-border bg-popover p-1 text-xs shadow-md"
            role="listbox"
            aria-label="Wiki-link suggestions"
          >
            {filteredWiki.map((name, idx) => (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={idx === wikiIndex}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyWikiItem(name)}
                className={`flex w-full truncate rounded px-2 py-1 text-left ${
                  idx === wikiIndex ? "bg-accent font-medium text-accent-foreground" : "hover:bg-accent/50"
                }`}
              >
                [[{name}]]
              </button>
            ))}
          </div>
        ) : null}

        <div ref={hostRef} className="min-h-0 flex-1 overflow-hidden" />
      </div>
    );
  },
);
