import { useId } from "react";
import { DISMISS_PRIORITY, useDismissLayer } from "@/hooks/use-global-shortcuts";

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  queue,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  queue?: {
    index: number;
    total: number;
  };
}) {
  const dialogId = useId();
  useDismissLayer(`confirm-dialog-${dialogId}`, DISMISS_PRIORITY.blockingModal, true, onCancel);

  return (
    <div className="palette-backdrop" onClick={onCancel}>
      <div
        className="palette confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <h2>{title}</h2>
        {queue && queue.total > 1 ? (
          <p>
            {queue.index} of {queue.total}
          </p>
        ) : null}
        <p className="max-h-60 overflow-y-auto break-words">{body}</p>
        <div className="confirm-actions">
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="is-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
