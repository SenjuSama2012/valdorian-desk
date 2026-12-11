import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, ExternalLink, Trash2 } from "lucide-react";
import { useNavigate } from "react-router";
import type { VoxBellCategory } from "@/desk";
import { useVoxBell } from "@/desk/voxBell";
import { WidgetPopover } from "./status-bar/WidgetPopover";

type FilterCategory = "all" | VoxBellCategory;

const CATEGORIES: readonly { id: FilterCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "agent", label: "Agent" },
  { id: "mcp", label: "MCP" },
  { id: "focus", label: "Focus" },
  { id: "sync", label: "Sync" },
  { id: "system", label: "System" },
];

type VoxBellProps = {
  open: boolean;
  barEl: HTMLElement | null;
  onToggle: () => void;
  onClose: () => void;
};

function severityBadgeClass(severity: "info" | "warn" | "error"): string {
  if (severity === "error") {
    return "bg-destructive/15 text-destructive";
  }
  if (severity === "warn") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300";
  }
  return "bg-muted text-muted-foreground";
}

export function VoxBell({ open, barEl, onToggle, onClose }: VoxBellProps) {
  const navigate = useNavigate();
  const { items, unreadCount, quietMode, toggleQuietMode, markAllRead, clearAll } = useVoxBell();
  const [filter, setFilter] = useState<FilterCategory>("all");
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (open && unreadCount > 0) {
      markAllRead();
    }
  }, [open, unreadCount, markAllRead]);

  const filtered = filter === "all" ? items : items.filter((item) => item.category === filter);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={
          quietMode
            ? `Vox Bell (Quiet Mode, ${unreadCount} unread)`
            : `Vox Bell (${unreadCount} unread)`
        }
        title={quietMode ? "Vox Bell — Quiet Mode active" : "Vox Bell notifications"}
        className={`desk-status-widget relative ${quietMode ? "text-amber-600 dark:text-amber-400" : ""}`}
      >
        {quietMode ? (
          <BellOff size={12} aria-hidden="true" />
        ) : (
          <Bell size={12} aria-hidden="true" />
        )}
        {unreadCount > 0 ? (
          <span className="ml-0.5 rounded-full bg-primary px-1 text-[10px] font-semibold leading-tight text-primary-foreground">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        ) : null}
      </button>

      <WidgetPopover
        open={open}
        title="Vox Bell"
        widgetId="vox-bell"
        barEl={barEl}
        triggerEl={triggerRef.current}
        onClose={onClose}
      >
        <div className="flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
            <button
              type="button"
              onClick={toggleQuietMode}
              aria-pressed={quietMode}
              className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                quietMode
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-800 dark:text-amber-200"
                  : "border-border bg-card text-foreground hover:bg-accent"
              }`}
            >
              {quietMode ? <BellOff size={12} aria-hidden="true" /> : <Bell size={12} aria-hidden="true" />}
              <span>{quietMode ? "Quiet Mode: On" : "Quiet Mode: Off"}</span>
            </button>
            <button
              type="button"
              onClick={clearAll}
              disabled={items.length === 0}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Trash2 size={11} aria-hidden="true" />
              <span>Clear all</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setFilter(cat.id)}
                className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                  filter === cat.id
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {filtered.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-muted-foreground">
              {items.length === 0 ? "All quiet on the desk." : "No notices in this category."}
            </p>
          ) : (
            <ul className="flex max-h-64 flex-col gap-1.5 overflow-y-auto pr-0.5">
              {filtered.map((item) => (
                <li
                  key={item.id}
                  className="rounded border border-border/60 bg-card/70 p-2 text-[11px]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-foreground">{item.title}</span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase ${severityBadgeClass(item.severity)}`}
                    >
                      {item.category}
                    </span>
                  </div>
                  {item.detail ? (
                    <p className="mt-0.5 break-words text-muted-foreground">{item.detail}</p>
                  ) : null}
                  {item.jumpRoute ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = item.jumpRoute;
                        if (target) {
                          onClose();
                          navigate(target);
                        }
                      }}
                      className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                      <span>Jump</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </WidgetPopover>
    </>
  );
}
