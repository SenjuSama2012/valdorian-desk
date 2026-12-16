import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, KeyRound, Terminal } from "lucide-react";
import { buildHermesApiKeyPrompt } from "../settings/accountSecurityModel";

export type KeyHelperOs = "linux" | "macos" | "windows";

export function detectDefaultKeyHelperOs(): KeyHelperOs {
  if (typeof navigator === "undefined") {
    return "linux";
  }
  const ua = `${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (ua.includes("mac") || ua.includes("darwin")) {
    return "macos";
  }
  if (ua.includes("win")) {
    return "windows";
  }
  return "linux";
}

export function buildSafeApiKeyClipboardCommand(os: KeyHelperOs): string {
  if (os === "macos") {
    return `grep -m1 '^API_SERVER_KEY=' ~/.hermes/.env | cut -d= -f2- | tr -d '\\r\\n"'\\' | pbcopy`;
  }
  if (os === "windows") {
    return `(Select-String -Path "$HOME\\.hermes\\.env" -Pattern '^API_SERVER_KEY=' | Select-Object -First 1).Line.Split('=',2)[1].Trim().Trim('"').Trim("'") | clip`;
  }
  return `grep -m1 '^API_SERVER_KEY=' ~/.hermes/.env | cut -d= -f2- | tr -d '\\r\\n"'\\' | (wl-copy 2>/dev/null || xclip -selection clipboard)`;
}

const OS_OPTIONS: readonly { id: KeyHelperOs; label: string }[] = [
  { id: "linux", label: "Linux" },
  { id: "macos", label: "macOS" },
  { id: "windows", label: "Windows" },
];

export type GatewayKeyHelperProps = {
  label?: string;
  defaultOpen?: boolean;
};

export function GatewayKeyHelper({
  label = "Get Key",
  defaultOpen = false,
}: GatewayKeyHelperProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [selectedOs, setSelectedOs] = useState<KeyHelperOs>(() => detectDefaultKeyHelperOs());
  const [copiedTarget, setCopiedTarget] = useState<"command" | "prompt" | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const copyTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
        copyTimeoutRef.current = null;
      }
    };
  }, []);

  const terminalCommand = buildSafeApiKeyClipboardCommand(selectedOs);
  const agentPrompt = buildHermesApiKeyPrompt();

  async function copyValue(target: "command" | "prompt", text: string) {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      if (copyTimeoutRef.current !== null) {
        window.clearTimeout(copyTimeoutRef.current);
      }
      copyTimeoutRef.current = window.setTimeout(() => {
        copyTimeoutRef.current = null;
        setCopiedTarget((current) => (current === target ? null : current));
      }, 2200);
    } catch {
      setCopyError("Could not access clipboard. Select and copy the text manually.");
    }
  }

  return (
    <div className="space-y-2 text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
      >
        {open ? (
          <ChevronDown size={12} aria-hidden="true" />
        ) : (
          <ChevronRight size={12} aria-hidden="true" />
        )}
        <KeyRound size={11} aria-hidden="true" />
        {label}
      </button>

      {open ? (
        <div className="space-y-3 rounded-[var(--desk-radius)] border border-border bg-background p-3 text-[11px]">
          {/* Safe OS-aware terminal clipboard command */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-medium text-foreground">
                <Terminal size={12} className="text-primary" aria-hidden="true" />
                Copy via terminal (never prints secret to stdout)
              </span>
              <div className="flex items-center gap-1" role="group" aria-label="Gateway OS">
                {OS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={selectedOs === opt.id}
                    onClick={() => setSelectedOs(opt.id)}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      selectedOs === opt.id
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border bg-card text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded border border-border/70 bg-muted/40 p-2 font-mono text-[10px] text-foreground">
              {terminalCommand}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[10px] text-muted-foreground">
                Headless SSH without clipboard forwarding? Copy the{" "}
                <code className="font-mono">API_SERVER_KEY=...</code> line from{" "}
                <code className="font-mono">~/.hermes/.env</code> and paste it directly — Desk
                strips <code className="font-mono">export</code>,{" "}
                <code className="font-mono">API_SERVER_KEY=</code>, and quotes automatically.
              </p>
              <button
                type="button"
                onClick={() => void copyValue("command", terminalCommand)}
                className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground hover:border-primary hover:bg-accent"
              >
                {copiedTarget === "command" ? (
                  <Check size={11} className="text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                {copiedTarget === "command" ? "Copied Command" : "Copy Command"}
              </button>
            </div>
          </div>

          {/* Safe agent prompt */}
          <div className="space-y-1.5 border-t border-border/60 pt-2.5">
            <p className="font-medium text-foreground">
              Or ask your Hermes agent directly (never prints the key in chat):
            </p>
            <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-border/70 bg-muted/40 p-2 font-mono text-[10px] text-foreground">
              {agentPrompt}
            </pre>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void copyValue("prompt", agentPrompt)}
                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground hover:border-primary hover:bg-accent"
              >
                {copiedTarget === "prompt" ? (
                  <Check size={11} className="text-emerald-500" aria-hidden="true" />
                ) : (
                  <Copy size={11} aria-hidden="true" />
                )}
                {copiedTarget === "prompt" ? "Copied Prompt" : "Copy Safe Prompt"}
              </button>
            </div>
          </div>

          {copyError ? (
            <p role="alert" className="text-[10px] text-destructive">
              {copyError}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
