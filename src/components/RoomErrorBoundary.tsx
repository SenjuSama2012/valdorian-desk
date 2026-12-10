import { Component, type ErrorInfo, type ReactNode } from "react";
import type { DeskHost } from "../desk";
import { reportDeskError } from "../diagnostics";
import { sanitizeDiagnosticsText } from "../diagnosticsFormat";

export type ErrorBoundaryVariant = "room" | "panel" | "fullscreen";

export type ErrorBoundaryProps = {
  host: DeskHost;
  resetKey: string;
  variant?: ErrorBoundaryVariant;
  title?: string;
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export class ErrorBoundary extends Component<ErrorBoundaryProps, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    const stack = [error.stack, info.componentStack].filter(Boolean).join("\n");
    const variant = this.props.variant ?? "room";
    reportDeskError(
      this.props.host,
      `${variant}:${this.props.resetKey}`,
      new Error(`${error.message}\n${stack}`),
    );
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.error !== null) {
      this.setState({ error: null });
    }
  }

  render(): ReactNode {
    if (!this.state.error) {
      return this.props.children;
    }

    const variant = this.props.variant ?? "room";
    const safeMessage = sanitizeDiagnosticsText(this.state.error.message);

    if (variant === "panel") {
      return (
        <div
          role="alert"
          className="flex h-full min-h-[120px] flex-col items-start justify-center gap-2 border border-destructive/30 bg-destructive/5 p-4 text-xs"
        >
          <p className="font-semibold text-destructive">
            {this.props.title ?? "This panel hit an error"}
          </p>
          <p className="w-full break-words rounded border border-border bg-card p-2 font-mono text-[11px] text-foreground">
            {safeMessage}
          </p>
          <button
            type="button"
            className="rounded border border-border bg-primary px-2.5 py-1 text-xs text-primary-foreground"
            onClick={() => this.setState({ error: null })}
          >
            Retry
          </button>
        </div>
      );
    }

    if (variant === "fullscreen") {
      return (
        <main className="flex min-h-screen flex-col items-center justify-center bg-background p-6">
          <div
            role="alert"
            className="flex w-full max-w-lg flex-col gap-3 rounded-[var(--desk-radius)] border border-destructive/40 bg-card p-6 shadow-md"
          >
            <h1 className="text-base font-semibold text-destructive">
              {this.props.title ?? "Unable to load this view"}
            </h1>
            <p className="break-words rounded border border-border bg-background p-3 font-mono text-xs text-foreground">
              {safeMessage}
            </p>
            <p className="text-xs text-muted-foreground">
              The error was written to Valdorian Desk diagnostics.
            </p>
            <div>
              <button
                type="button"
                className="rounded border border-border bg-primary px-3 py-1.5 text-xs text-primary-foreground"
                onClick={() => this.setState({ error: null })}
              >
                Retry
              </button>
            </div>
          </div>
        </main>
      );
    }

    return (
      <main className="mx-auto flex max-w-xl flex-col gap-3 p-6">
        <h1 className="text-lg font-semibold text-destructive">
          {this.props.title ?? "This room hit an error"}
        </h1>
        <p className="rounded border border-border bg-card p-3 font-mono text-xs text-foreground">
          {safeMessage}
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
}

export function RoomErrorBoundary({
  host,
  resetKey,
  children,
}: {
  host: DeskHost;
  resetKey: string;
  children: ReactNode;
}) {
  return (
    <ErrorBoundary host={host} resetKey={resetKey} variant="room">
      {children}
    </ErrorBoundary>
  );
}
