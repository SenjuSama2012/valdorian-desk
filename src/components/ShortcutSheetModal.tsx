import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Keyboard, X } from "lucide-react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";
import { useLook, wornName } from "@/look";

type ShortcutSheetModalProps = {
  open: boolean;
  onClose: () => void;
};

type ShortcutRow = {
  keys: string;
  label: string;
};

export function ShortcutSheetModal({ open, onClose }: ShortcutSheetModalProps) {
  const { paint } = useLook();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useDismissLayer("shortcut-sheet", DISMISS_PRIORITY.blockingModal, open, onClose, {
    occludesWebview: true,
  });

  useEffect(() => {
    if (open) {
      previousFocusRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      closeBtnRef.current?.focus();
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const chatName = wornName("Chat", "chat", paint);

  const globalRows: ShortcutRow[] = [
    { keys: "Ctrl+K / Cmd+K", label: "Global Command Palette & Quick-Capture" },
    { keys: "F1", label: "Open Desk Field Manual" },
    { keys: "?", label: "Open this keyboard shortcut sheet" },
    { keys: "Ctrl+J", label: "Toggle Agent Drawer" },
    { keys: "Ctrl+B", label: "Toggle sidebar" },
    { keys: "Ctrl+Z", label: "Undo active Desk command (8s toast)" },
    { keys: "Ctrl+1 – 7", label: "Jump directly to rooms" },
    { keys: "Ctrl+,", label: "Open Settings" },
    { keys: "Ctrl+= / - / 0", label: "Zoom interface in / out / reset" },
    { keys: "Ctrl+Q / Cmd+Q", label: "Quit Valdorian Desk" },
    { keys: "Alt+T", label: "Start / pause Focus Vigil timer" },
    { keys: "Alt+Space", label: "Play / pause system media" },
    { keys: "Alt+Shift+Space", label: "Play / pause audiobook" },
    { keys: "Esc", label: "Dismiss topmost modal, popover, or pane" },
  ];

  const chordRows: ShortcutRow[] = [
    { keys: "g h", label: wornName("Home", "home", paint) },
    { keys: "g f", label: wornName("Focus", "focus", paint) },
    { keys: "g b", label: wornName("Boards", "boards", paint) },
    { keys: "g c", label: wornName("Calendar", "calendar", paint) },
    { keys: "g l", label: wornName("Lyceum", "writing-desk", paint) },
    { keys: "g r", label: wornName("Library", "library", paint) },
    { keys: "g t", label: chatName },
    { keys: "g s", label: "Settings" },
  ];

  const modal = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-[var(--desk-radius)] border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Keyboard size={16} aria-hidden="true" />
            <span>Desk Keyboard Shortcuts</span>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto grid gap-6 p-4 md:grid-cols-2">
          <section>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Global &amp; Controls
            </h3>
            <dl className="flex flex-col gap-1.5 text-xs">
              {globalRows.map((row) => (
                <div
                  key={row.keys}
                  className="flex items-center justify-between gap-3 rounded px-1.5 py-1 hover:bg-muted/50"
                >
                  <dt className="text-foreground">{row.label}</dt>
                  <dd className="shrink-0">
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {row.keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section>
            <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Chord Navigation (1s window)
            </h3>
            <dl className="flex flex-col gap-1.5 text-xs">
              {chordRows.map((row) => (
                <div
                  key={row.keys}
                  className="flex items-center justify-between gap-3 rounded px-1.5 py-1 hover:bg-muted/50"
                >
                  <dt className="text-foreground">{row.label}</dt>
                  <dd className="shrink-0">
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {row.keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
