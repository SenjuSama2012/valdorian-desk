import { Cpu } from "lucide-react";
import { useNavigate } from "react-router";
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
