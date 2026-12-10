import { Component, type ErrorInfo, type ReactNode } from "react";
import type { DeskHost } from "../desk";
import { reportDeskError } from "../diagnostics";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";

type Props = {
  host: DeskHost;
  resetKey: string;
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class RoomErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = [error.stack, info.componentStack].filter(Boolean).join("\n");
    reportDeskError(
      this.props.host,
      `room:${this.props.resetKey}`,
      new Error(`${error.message}\n${stack}`),
    );
  }

  componentDidUpdate(prevProps: Props): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="mx-auto flex max-w-xl flex-col gap-3 p-6">
          <h1 className="text-lg font-semibold text-destructive">This room hit an error</h1>
          <p className="rounded border border-border bg-card p-3 font-mono text-xs text-foreground">
            {sanitizeDiagnosticsText(this.state.error.message)}
          </p>
          <p className="text-xs text-muted-foreground">
            The error was written to Valdorian Desk diagnostics (Settings → Diagnostics). You can
            retry this room or switch to another room in the sidebar.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="rounded border border-border bg-primary px-3 py-1.5 text-xs text-primary-foreground"
              onClick={() => this.setState({ error: null })}
            >
              Retry Room
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
