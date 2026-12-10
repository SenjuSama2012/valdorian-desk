import { useCallback, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router";
import { useDesk } from "@/desk";
import { formatLocalNow } from "@/home/homeModel";
import { useLook, wornName } from "@/look";
import type { SharedWidgetProps } from "./HermesWidget";
import { useVisibilityPoll } from "./statusBarModel";
import { WidgetPopover } from "./WidgetPopover";

export function RemindersWidget({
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
  const desk = useDesk();
  const navigate = useNavigate();
  const { paint } = useLook();
  const [dueCount, setDueCount] = useState(0);
  const seqRef = useRef(0);

  const pollReminders = useCallback(() => {
    const seq = ++seqRef.current;
    desk
      .dueBoardCards(formatLocalNow(new Date()))
      .then((cards) => {
        if (seq === seqRef.current) {
          setDueCount(cards.length);
        }
      })
      .catch(() => undefined);
  }, []);

  useVisibilityPoll(pollReminders, 60_000);

  const boardsLabel = wornName("Boards", "boards", paint);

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
        <Bell size={12} aria-hidden="true" />
        <span>{dueCount === 0 ? "No reminders" : `${dueCount} due`}</span>
      </button>

      <WidgetPopover
        open={open}
        title="Due Reminders"
        widgetId="reminders"
        order={order}
        barEl={barEl}
        triggerEl={triggerEl}
        onMove={onMove}
        onClose={onClose}
      >
        <div className="space-y-2">
          <p className="text-muted-foreground">
            {dueCount === 0
              ? "No due board reminders right now."
              : `${dueCount} board card reminder(s) due.`}
          </p>
          <button
            type="button"
            className="text-primary underline-offset-2 hover:underline"
            onClick={() => {
              onClose();
              void navigate("/boards");
            }}
          >
            Open {boardsLabel} →
          </button>
        </div>
      </WidgetPopover>
    </>
  );
}
