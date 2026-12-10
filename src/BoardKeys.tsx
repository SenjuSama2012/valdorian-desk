export const cardTemplates = [
  {
    id: "bug",
    name: "Bug",
    description: "Steps\n\nExpected\n\nActual\n",
  },
  {
    id: "feature",
    name: "Feature",
    description: "What it should do\n\nNotes\n",
  },
] as const;

export type PaletteKind = "card" | "column" | "board" | "action";

export type PaletteEntry = {
  id: string;
  kind: PaletteKind;
  label: string;
  hint: string;
};

const SHORTCUTS: readonly [string, string][] = [
  ["Arrow keys", "Move between cards"],
  ["Enter", "Open a card"],
  ["Escape", "Close the card, palette, or this list"],
  ["Tab", "Jump to the next column"],
  ["Space", "Toggle complete"],
  ["Delete or Backspace", "Ask, then send the card to Completed"],
  ["Ctrl+Z", "Undo the last board action"],
  ["/", "Filter cards by title"],
  ["?", "Show these shortcuts"],
  ["Ctrl+K", "Open the command palette"],
];

export function BoardPalette({
  query,
  entries,
  index,
  onQuery,
  onHover,
  onRun,
  onClose,
}: {
  query: string;
  entries: readonly PaletteEntry[];
  index: number;
  onQuery: (value: string) => void;
  onHover: (index: number) => void;
  onRun: (index: number) => void;
  onClose: () => void;
}) {
  const chosen = entries.length === 0 ? 0 : Math.min(index, entries.length - 1);
  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
      >
        <input
          data-palette="query"
          autoFocus
          value={query}
          placeholder="Search cards"
          aria-label="Search cards"
          onChange={(event) => onQuery(event.currentTarget.value)}
        />
        {entries.length === 0 ? <p className="palette-empty">Nothing matches.</p> : null}
        <ul>
          {entries.map((entry, entryIndex) => (
            <li key={entry.id}>
              <button
                type="button"
                className={entryIndex === chosen ? "is-on" : undefined}
                onMouseEnter={() => onHover(entryIndex)}
                onClick={() => onRun(entryIndex)}
              >
                <span className="palette-kind">{entry.kind}</span>
                <span className="palette-label">{entry.label}</span>
                <span className="palette-hint">{entry.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function ShortcutOverlay({ onClose }: { onClose: () => void }) {
  return (
    <div className="palette-backdrop" onClick={onClose}>
      <div
        className="palette shortcut-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts"
        onClick={(event) => event.stopPropagation()}
      >
        <h2>Shortcuts</h2>
        <ul>
          {SHORTCUTS.map(([keys, what]) => (
            <li key={keys}>
              <span>{keys}</span>
              <span>{what}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
