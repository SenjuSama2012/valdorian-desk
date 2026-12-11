import { useEffect, useState } from "react";
import { AlertCircle } from "lucide-react";
import { useNavigate } from "react-router";
import {
  clearUnreadErrors,
  getUnreadErrorCount,
  subscribeUnreadErrors,
} from "@/diagnostics";

export function DiagnosticsErrorDot() {
  const navigate = useNavigate();
  const [count, setCount] = useState<number>(() => getUnreadErrorCount());

  useEffect(() => {
    return subscribeUnreadErrors(setCount);
  }, []);

  if (count <= 0) {
    return null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        clearUnreadErrors();
        void navigate("/settings?section=diagnostics&severity=ERROR");
      }}
      aria-label={`${count} unread error${count === 1 ? "" : "s"} — open diagnostics`}
      title="Open Diagnostics (Errors)"
      className="desk-status-widget text-destructive hover:text-destructive"
    >
      <span className="h-1.5 w-1.5 rounded-full bg-destructive" aria-hidden="true" />
      <AlertCircle size={12} aria-hidden="true" />
      <span className="font-mono font-semibold">{count}</span>
    </button>
  );
}
