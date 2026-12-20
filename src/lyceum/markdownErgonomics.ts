export type AutoPairPlan = {
  insert: string;
  cursorOffset: number;
  skipOnly?: boolean;
};

const ASYMMETRIC_PAIRS: Readonly<Record<string, string>> = {
  "[": "]",
  "(": ")",
};

const CLOSING_TO_OPENING: Readonly<Record<string, string>> = {
  "]": "[",
  ")": "(",
};

const SYMMETRIC_DELIMITERS: ReadonlySet<string> = new Set(["*", "_", "`"]);

function isWordChar(ch: string): boolean {
  return /^[a-zA-Z0-9]$/.test(ch);
}

/**
 * Plans auto-pairing, multi-delimiter expansion (`**bold**`, `__italic__`, ```` ```fence``` ````),
 * skip-over, and selection wrapping for Markdown delimiters outside fenced code blocks.
 */
export function planMarkdownAutoPair(
  lineText: string,
  offsetInLine: number,
  typed: string,
  inFence: boolean,
  inInlineCode: boolean,
): AutoPairPlan | null {
  if (inFence) {
    return null;
  }
  const prevChar = offsetInLine > 0 ? (lineText[offsetInLine - 1] ?? "") : "";
  const nextChar = lineText[offsetInLine] ?? "";

  // Asymmetric openers: [ and (
  const closeForOpen = ASYMMETRIC_PAIRS[typed];
  if (closeForOpen) {
    if (inInlineCode) return null;
    if (typed === "[" && offsetInLine >= 2 && lineText.slice(offsetInLine - 2, offsetInLine) === "[[") {
      return null;
    }
    return { insert: `${typed}${closeForOpen}`, cursorOffset: 1 };
  }

  // Asymmetric closers: ] and )
  if (CLOSING_TO_OPENING[typed]) {
    if (inInlineCode) return null;
    if (nextChar === typed) {
      return { insert: "", cursorOffset: 1, skipOnly: true };
    }
    return null;
  }

  // Symmetric multi-delimiter pairs: *, _, `
  if (SYMMETRIC_DELIMITERS.has(typed)) {
    // Inside inline backticks, allow closing backtick skip-over or expansion
    if (inInlineCode && typed !== "`") {
      return null;
    }

    // Empty-pair expansion: *|* -> **|**, _|_ -> __|__, `|` -> ``|`` -> ```|```
    if (prevChar === typed && nextChar === typed) {
      if (typed === "`") {
        // Count consecutive ticks on both sides; allow expansion up to 3 (for fenced blocks)
        let leftTicks = 0;
        for (let i = offsetInLine - 1; i >= 0 && lineText[i] === "`"; i -= 1) leftTicks += 1;
        let rightTicks = 0;
        for (let i = offsetInLine; i < lineText.length && lineText[i] === "`"; i += 1) rightTicks += 1;
        if (leftTicks === rightTicks && leftTicks < 3) {
          return { insert: "``", cursorOffset: 1 };
        }
      } else {
        // * or _: expand single pair to double pair
        const twoLeft = offsetInLine >= 2 && lineText[offsetInLine - 2] === typed;
        const twoRight = lineText[offsetInLine + 1] === typed;
        if (!twoLeft && !twoRight) {
          return { insert: `${typed}${typed}`, cursorOffset: 1 };
        }
      }
      return { insert: "", cursorOffset: 1, skipOnly: true };
    }

    // Skip over closing delimiter after non-empty content (e.g. `code|`, *word|*)
    if (nextChar === typed && prevChar !== "" && prevChar !== " " && prevChar !== "\t") {
      return { insert: "", cursorOffset: 1, skipOnly: true };
    }

    // Word-boundary guard for * and _ (avoid foo_bar, 2*3)
    if ((typed === "*" || typed === "_") && isWordChar(prevChar)) {
      return null;
    }
    if (typed === "`" && inInlineCode) {
      return null;
    }
    return { insert: `${typed}${typed}`, cursorOffset: 1 };
  }

  // Double quote: auto-pair at start-of-line or after whitespace/opening bracket; skip over closing
  if (typed === '"') {
    if (inInlineCode) return null;
    if (nextChar === '"') {
      return { insert: "", cursorOffset: 1, skipOnly: true };
    }
    if (
      prevChar === "" ||
      prevChar === " " ||
      prevChar === "\t" ||
      prevChar === "(" ||
      prevChar === "["
    ) {
      return { insert: '""', cursorOffset: 1 };
    }
    return null;
  }

  return null;
}

const DELETABLE_PAIRS: ReadonlySet<string> = new Set(["[]", "()", '""', "``", "**", "__"]);

/**
 * Returns true if a collapsed cursor sitting between `prevChar` and `nextChar`
 * should delete both matching delimiter characters on `Backspace`.
 */
export function shouldBackspaceDeletePair(prevChar: string, nextChar: string): boolean {
  return DELETABLE_PAIRS.has(`${prevChar}${nextChar}`);
}

const TASK_LIST_RE = /^(\s*)([-*+])\s+\[([ xX])\]\s*(.*)$/;
const UNORDERED_LIST_RE = /^(\s*)([-*+])\s+(.*)$/;
const ORDERED_LIST_RE = /^(\s*)(\d+)([.)])\s+(.*)$/;
const BLOCKQUOTE_RE = /^(\s*(?:>\s*)+)(.*)$/;

export type SmartEnterPlan =
  | { kind: "continue"; from: number; to: number; insert: string }
  | { kind: "exit"; from: number; to: number; insert: string };

/**
 * Computes smart `Enter` continuation or empty-item exit for task lists, unordered lists,
 * ordered lists, and blockquotes. Always checks task lists BEFORE unordered lists.
 */
export function planSmartEnter(
  lineFrom: number,
  lineText: string,
  offsetInLine: number,
  inFence: boolean,
): SmartEnterPlan | null {
  if (inFence) {
    return null;
  }
  const before = lineText.slice(0, offsetInLine);
  const after = lineText.slice(offsetInLine);
  const lineTo = lineFrom + lineText.length;

  // 1. Task list FIRST (prevents unordered-list regex from colliding with `- [ ] `)
  const taskMatch = TASK_LIST_RE.exec(lineText);
  if (taskMatch) {
    const indent = taskMatch[1] ?? "";
    const marker = taskMatch[2] ?? "-";
    const content = (taskMatch[4] ?? "").trim();
    if (content.length === 0) {
      return { kind: "exit", from: lineFrom, to: lineTo, insert: "" };
    }
    const prefix = `${indent}${marker} [ ] `;
    return {
      kind: "continue",
      from: lineFrom + offsetInLine,
      to: lineFrom + offsetInLine,
      insert: `\n${prefix}`,
    };
  }

  // 2. Unordered list
  const ulMatch = UNORDERED_LIST_RE.exec(lineText);
  if (ulMatch) {
    const indent = ulMatch[1] ?? "";
    const marker = ulMatch[2] ?? "-";
    const content = (ulMatch[3] ?? "").trim();
    if (content.length === 0 && before.trim().length === marker.length && after.trim().length === 0) {
      return { kind: "exit", from: lineFrom, to: lineTo, insert: "" };
    }
    if (content.length === 0) {
      return { kind: "exit", from: lineFrom, to: lineTo, insert: "" };
    }
    return {
      kind: "continue",
      from: lineFrom + offsetInLine,
      to: lineFrom + offsetInLine,
      insert: `\n${indent}${marker} `,
    };
  }

  // 3. Ordered list (`1. ` or `1) `)
  const olMatch = ORDERED_LIST_RE.exec(lineText);
  if (olMatch) {
    const indent = olMatch[1] ?? "";
    const num = Number.parseInt(olMatch[2] ?? "1", 10);
    const delim = olMatch[3] ?? ".";
    const content = (olMatch[4] ?? "").trim();
    if (content.length === 0) {
      return { kind: "exit", from: lineFrom, to: lineTo, insert: "" };
    }
    const nextNum = Number.isFinite(num) ? num + 1 : 2;
    return {
      kind: "continue",
      from: lineFrom + offsetInLine,
      to: lineFrom + offsetInLine,
      insert: `\n${indent}${nextNum}${delim} `,
    };
  }

  // 4. Blockquote (`> `)
  const bqMatch = BLOCKQUOTE_RE.exec(lineText);
  if (bqMatch) {
    const rawPrefix = bqMatch[1] ?? "> ";
    const content = (bqMatch[2] ?? "").trim();
    if (content.length === 0) {
      return { kind: "exit", from: lineFrom, to: lineTo, insert: "" };
    }
    const prefix = rawPrefix.endsWith(" ") ? rawPrefix : `${rawPrefix} `;
    return {
      kind: "continue",
      from: lineFrom + offsetInLine,
      to: lineFrom + offsetInLine,
      insert: `\n${prefix}`,
    };
  }

  return null;
}

const ANY_LIST_LINE_RE = /^\s*(?:[-*+]|\d+[.)])\s+/;

export function isListLine(lineText: string): boolean {
  return ANY_LIST_LINE_RE.test(lineText);
}

/**
 * Computes line indent (`+2 spaces`) or outdent (`-up to 2 spaces`) edits for list items.
 * For mixed selections, modifies ONLY list lines and leaves non-list lines untouched.
 * Returns `null` when no line in the range is a list item so callers fall back to default Tab.
 */
export function planListIndentChanges(
  lines: readonly { from: number; text: string }[],
  direction: "indent" | "outdent",
): Array<{ from: number; to: number; insert: string }> | null {
  const listLines = lines.filter((line) => isListLine(line.text));
  if (listLines.length === 0) {
    return null;
  }
  const changes: Array<{ from: number; to: number; insert: string }> = [];
  for (const line of listLines) {
    if (direction === "indent") {
      changes.push({ from: line.from, to: line.from, insert: "  " });
    } else {
      const leading = /^( {1,2})/.exec(line.text);
      if (leading && leading[1]) {
        changes.push({ from: line.from, to: line.from + leading[1].length, insert: "" });
      }
    }
  }
  return changes;
}
