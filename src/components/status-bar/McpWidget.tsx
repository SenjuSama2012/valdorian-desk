import { useEffect, useState } from "react";
import { Cpu } from "lucide-react";
import { useNavigate } from "react-router";
import { useMcpApproval } from "@/mcpApprovalContext";
import type { SharedWidgetProps } from "./HermesWidget";
import { WidgetPopover } from "./WidgetPopover";

export function McpWidget({
  open,
  order,
  barEl,
  triggerEl,
  setTriggerRef,
  dropEdge,
  onToggle,
  onClose,
  onMove,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: SharedWidgetProps) {
  const navigate = useNavigate();
  const { queue, badgePulseSeq, reopen } = useMcpApproval();
  const pendingCount = queue.length;
  const pendingLabel =
    pendingCount === 1 ? "1 pending approval" : `${pendingCount} pending approvals`;
  const [pulsing, setPulsing] = useState(false);

  useEffect(() => {
    if (badgePulseSeq <= 0 || pendingCount === 0) {
      setPulsing(false);
      return;
    }
    setPulsing(true);
    const timer = window.setTimeout(() => setPulsing(false), 1800);
    return () => window.clearTimeout(timer);
  }, [badgePulseSeq, pendingCount]);

  return (
    <>
      <button
        ref={setTriggerRef}
        type="button"
        draggable
        data-drop-edge={dropEdge ?? undefined}
        className="desk-status-widget"
        aria-expanded={open}
        onClick={onToggle}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
      >
        <Cpu size={12} aria-hidden="true" />
        <span>Desk MCP</span>
      </button>

      {pendingCount > 0 ? (
        <button
          type="button"
          onClick={reopen}
          aria-label={`${pendingLabel}. Click to review.`}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-800 hover:bg-amber-500/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 dark:text-amber-200 ${
            pulsing ? "motion-safe:animate-pulse" : ""
          }`}
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
            aria-hidden="true"
          />
          <span className="tabular-nums">{pendingLabel}</span>
        </button>
      ) : null}

      <WidgetPopover
        open={open}
        title="Local Desk MCP"
        widgetId="mcp"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2">
          <p className="text-muted-foreground">
            Embedded Streamable HTTP MCP endpoint at 127.0.0.1:14210.
          </p>
          <button
            type="button"
            className="text-primary underline-offset-2 hover:underline"
            onClick={() => {
              onClose();
              void navigate("/settings?section=mcp");
            }}
          >
            Open Settings →
          </button>
        </div>
      </WidgetPopover>
    </>
  );
}
