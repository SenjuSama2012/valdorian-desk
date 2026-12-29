import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { isValidMathExpr, KATEX_RENDER_OPTIONS } from "./math";

type KatexModule = {
  render: (
    expression: string,
    baseNode: HTMLElement,
    options?: Record<string, unknown>,
  ) => void;
};

function isKatexModule(value: unknown): value is KatexModule {
  return (
    typeof value === "object" &&
    value !== null &&
    "render" in value &&
    typeof value.render === "function"
  );
}

let katexLoaderPromise: Promise<KatexModule> | null = null;

function loadKatex(): Promise<KatexModule> {
  if (!katexLoaderPromise) {
    katexLoaderPromise = Promise.all([
      import("katex"),
      import("katex/dist/katex.min.css"),
    ]).then(([mod]) => {
      const candidate: unknown = mod.default ?? mod;
      if (isKatexModule(candidate)) {
        return candidate;
      }
      if (isKatexModule(mod)) {
        return mod;
      }
      throw new Error("KaTeX module failed to expose render().");
    });
  }
  return katexLoaderPromise;
}

class MathErrorBoundary extends Component<
  { fallback: string; displayMode: boolean; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return this.props.displayMode ? (
        <pre className="my-2 overflow-x-auto rounded border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-foreground">
          {`$$${this.props.fallback}$$`}
        </pre>
      ) : (
        <code className="rounded bg-muted/60 px-1 font-mono text-xs text-foreground">
          {`$${this.props.fallback}$`}
        </code>
      );
    }
    return this.props.children;
  }
}

function MathNodeInner({
  expr,
  displayMode,
}: {
  expr: string;
  displayMode: boolean;
}) {
  const containerRef = useRef<HTMLSpanElement | HTMLDivElement | null>(null);
  const trimmed = expr.trim();
  const valid = isValidMathExpr(trimmed);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const effectiveStatus = valid ? status : "error";

  useEffect(() => {
    if (!valid) {
      return;
    }
    let cancelled = false;
    void loadKatex()
      .then((katex) => {
        if (cancelled) return;
        const el = containerRef.current;
        if (!el) return;
        el.replaceChildren();
        katex.render(trimmed, el, {
          ...KATEX_RENDER_OPTIONS,
          displayMode,
        });
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) {
          setStatus("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [trimmed, valid, displayMode]);

  if (displayMode) {
    return (
      <div className="my-3 max-w-full overflow-x-auto rounded-[var(--desk-radius)] border border-border/50 bg-card/40 px-3 py-2 text-center">
        <div
          ref={(node) => {
            containerRef.current = node;
          }}
          className={effectiveStatus === "ready" ? "inline-block max-w-full" : "sr-only"}
        />
        {effectiveStatus !== "ready" ? (
          <code className="font-mono text-xs text-muted-foreground">{`$$${expr}$$`}</code>
        ) : null}
      </div>
    );
  }

  return (
    <span className="inline-block max-w-full overflow-x-auto align-middle">
      <span
        ref={(node) => {
          containerRef.current = node;
        }}
        className={effectiveStatus === "ready" ? "" : "sr-only"}
      />
      {effectiveStatus !== "ready" ? (
        <code className="rounded bg-muted/60 px-1 font-mono text-xs text-muted-foreground">
          {`$${expr}$`}
        </code>
      ) : null}
    </span>
  );
}

export function MathNode({
  expr,
  displayMode = false,
}: {
  expr: string;
  displayMode?: boolean;
}) {
  return (
    <MathErrorBoundary fallback={expr} displayMode={displayMode}>
      <MathNodeInner expr={expr} displayMode={displayMode} />
    </MathErrorBoundary>
  );
}
