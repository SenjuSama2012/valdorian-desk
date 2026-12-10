import { useCallback, useRef, useState, type DragEvent } from "react";
import { FactionEmblem } from "@/emblems";
import { useLook } from "@/look";
import { FocusSheetWidget } from "./status-bar/FocusSheetWidget";
import { FocusTimerWidget } from "./status-bar/FocusTimerWidget";
import { HermesWidget, type SharedWidgetProps } from "./status-bar/HermesWidget";
import { McpWidget } from "./status-bar/McpWidget";
import { MediaWidget } from "./status-bar/MediaWidget";
import { RemindersWidget } from "./status-bar/RemindersWidget";
import { SyncWidget } from "./status-bar/SyncWidget";
import {
  isStatusWidgetId,
  loadWidgetOrder,
  moveWidget,
  reorderWidgets,
  saveWidgetOrder,
  type DropEdge,
  type StatusWidgetId,
} from "./status-bar/statusBarModel";

export type { StatusWidgetId } from "./status-bar/statusBarModel";

type DragIndicator = {
  targetId: StatusWidgetId;
  edge: DropEdge;
};

export function DeskStatusBar() {
  const { paint } = useLook();
  const [order, setOrder] = useState<StatusWidgetId[]>(() => loadWidgetOrder());
  const [openWidget, setOpenWidget] = useState<StatusWidgetId | null>(null);
  const [draggingId, setDraggingId] = useState<StatusWidgetId | null>(null);
  const [dropIndicator, setDropIndicator] = useState<DragIndicator | null>(null);

  const [barEl, setBarEl] = useState<HTMLElement | null>(null);
  const triggerRefs = useRef<Partial<Record<StatusWidgetId, HTMLButtonElement | null>>>({});

  const closePopover = useCallback(() => setOpenWidget(null), []);

  const handleMove = useCallback((id: StatusWidgetId, delta: -1 | 1) => {
    setOrder((current) => {
      const next = moveWidget(current, id, delta);
      saveWidgetOrder(next);
      return next;
    });
  }, []);

  const handleDragStart = useCallback((id: StatusWidgetId, event: DragEvent<HTMLButtonElement>) => {
    event.dataTransfer.setData("text/plain", id);
    event.dataTransfer.effectAllowed = "move";
    setDraggingId(id);
    setOpenWidget(null);
  }, []);

  const handleDragOver = useCallback(
    (targetId: StatusWidgetId, event: DragEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (!draggingId || draggingId === targetId) {
        setDropIndicator(null);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      const edge: DropEdge = event.clientX < rect.left + rect.width / 2 ? "left" : "right";
      setDropIndicator((prev) =>
        prev && prev.targetId === targetId && prev.edge === edge ? prev : { targetId, edge },
      );
    },
    [draggingId],
  );

  const handleDrop = useCallback(
    (targetId: StatusWidgetId, event: DragEvent<HTMLButtonElement>) => {
      event.preventDefault();
      const rawSource = draggingId ?? event.dataTransfer.getData("text/plain");
      if (!isStatusWidgetId(rawSource) || rawSource === targetId) {
        setDraggingId(null);
        setDropIndicator(null);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      const edge: DropEdge = event.clientX < rect.left + rect.width / 2 ? "left" : "right";
      setOrder((current) => {
        const next = reorderWidgets(current, rawSource, targetId, edge);
        saveWidgetOrder(next);
        return next;
      });
      setDraggingId(null);
      setDropIndicator(null);
    },
    [draggingId],
  );

  const handleDragEnd = useCallback(() => {
    setDraggingId(null);
    setDropIndicator(null);
  }, []);

  function sharedPropsFor(id: StatusWidgetId): SharedWidgetProps {
    return {
      open: openWidget === id,
      order,
      barEl,
      triggerEl: triggerRefs.current[id] ?? null,
      setTriggerRef: (el) => {
        triggerRefs.current[id] = el;
      },
      dropEdge: dropIndicator?.targetId === id ? dropIndicator.edge : null,
      onToggle: () => setOpenWidget((cur) => (cur === id ? null : id)),
      onClose: closePopover,
      onMove: (delta) => handleMove(id, delta),
      onDragStart: (event) => handleDragStart(id, event),
      onDragOver: (event) => handleDragOver(id, event),
      onDrop: (event) => handleDrop(id, event),
      onDragEnd: handleDragEnd,
    };
  }

  return (
    <footer ref={setBarEl} className="desk-status-bar relative" aria-label="Desk Status Bar">
      <div className="desk-status-widgets">
        <FactionEmblem paint={paint} className="h-3.5 w-3.5 shrink-0 text-[var(--mark)]" />
        {order.map((id) => {
          const props = sharedPropsFor(id);
          if (id === "hermes") return <HermesWidget key={id} {...props} />;
          if (id === "mcp") return <McpWidget key={id} {...props} />;
          if (id === "sync") return <SyncWidget key={id} {...props} />;
          if (id === "focus-timer") return <FocusTimerWidget key={id} {...props} />;
          if (id === "focus-sheet") return <FocusSheetWidget key={id} {...props} />;
          if (id === "media") return <MediaWidget key={id} {...props} />;
          if (id === "reminders") return <RemindersWidget key={id} {...props} />;
          return null;
        })}
      </div>

      <span className="hidden shrink-0 text-[11px] opacity-75 lg:inline">
        Ctrl+1–7 rooms · Ctrl+J agents
      </span>
    </footer>
  );
}
