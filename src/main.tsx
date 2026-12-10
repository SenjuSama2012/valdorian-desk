import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router";
import { TauriThemeSync, ThemeProvider } from "@/components/theme-provider";
import { createDeskHost, DeskProvider, type DeskHost } from "@/desk";
import { installGlobalErrorHandlers } from "@/diagnostics";
import { sanitizeDiagnosticsText } from "@/diagnosticsFormat";
import App from "./App";
import "@/styles/globals.css";

type BootstrapState =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; host: DeskHost };

function DeskBootstrap() {
  const [state, setState] = useState<BootstrapState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    let cleanupErrorHandlers: (() => void) | null = null;
    void createDeskHost()
      .then((host) => {
        if (cancelled) {
          return;
        }
        cleanupErrorHandlers = installGlobalErrorHandlers(host);
        setState({ kind: "ready", host });
      })
      .catch((err: unknown) => {
        if (cancelled) {
          return;
        }
        const raw = err instanceof Error ? err.message : String(err);
        setState({
          kind: "error",
          message: sanitizeDiagnosticsText(raw) || "Unable to initialize Desk host.",
        });
      });
    return () => {
      cancelled = true;
      cleanupErrorHandlers?.();
    };
  }, []);

  if (state.kind === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
        Starting Valdorian Desk…
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center">
        <div
          role="alert"
          className="max-w-md space-y-2 rounded-lg border border-destructive/40 bg-destructive/10 p-4"
        >
          <h1 className="text-sm font-semibold text-foreground">Unable to start Valdorian Desk</h1>
          <p className="text-xs text-destructive">{state.message}</p>
        </div>
      </main>
    );
  }

  return (
    <DeskProvider host={state.host}>
      <TauriThemeSync />
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </DeskProvider>
  );
}

const root = document.getElementById("root");
if (root) {
  ReactDOM.createRoot(root).render(
    <React.StrictMode>
      <ThemeProvider>
        <DeskBootstrap />
      </ThemeProvider>
    </React.StrictMode>,
  );
}
