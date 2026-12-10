import { useState } from "react";
import { BookOpen, Bot, Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  buildSyncServerDockerSnippet,
  buildSyncServerHermesPrompt,
} from "@/settings/accountSecurityModel";
import { SyncServerGuideModal } from "@/settings/SyncServerGuideModal";

export type SyncServerDeployCardProps = {
  /** Optional Hermes handoff callback; omitted during Onboarding outside <Shell> so there are zero dead clicks. */
  onAskHermes?: (prompt: string) => void;
};

export function SyncServerDeployCard({ onAskHermes }: SyncServerDeployCardProps) {
  const [copiedDeploy, setCopiedDeploy] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);

  async function handleCopyDeploy() {
    setCopyError(null);
    try {
      await navigator.clipboard.writeText(buildSyncServerDockerSnippet());
      setCopiedDeploy(true);
      window.setTimeout(() => setCopiedDeploy(false), 2500);
    } catch {
      setCopyError("Could not copy deploy commands to clipboard.");
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
      <p className="text-muted-foreground">
        <strong className="text-foreground">valdorian-sync</strong> is a lightweight companion
        service you self-host on your own computer, homelab, or VPS (Docker or Linux systemd). It
        stores only end-to-end encrypted blobs.
      </p>

      <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
        <li>Run the Docker Compose snippet below (or hand it to your Hermes agent).</li>
        <li>Copy the one-time owner bootstrap token printed by the last command.</li>
        <li>Paste your Sync Server URL and bootstrap token into the form below.</li>
      </ol>

      <pre className="overflow-x-auto rounded-md border border-border bg-background p-2.5 font-mono text-[11px] leading-relaxed text-foreground">
        {buildSyncServerDockerSnippet()}
      </pre>

      {copyError ? (
        <p role="alert" className="text-xs text-destructive">
          {copyError}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
        <Button type="button" size="sm" variant="outline" onClick={() => void handleCopyDeploy()}>
          {copiedDeploy ? (
            <>
              <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
              Copied Commands
            </>
          ) : (
            <>
              <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
              Copy Deploy Commands
            </>
          )}
        </Button>

        {onAskHermes ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onAskHermes(buildSyncServerHermesPrompt())}
          >
            <Bot className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
            Ask Hermes to Deploy Sync Server
          </Button>
        ) : null}

        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="border border-primary/30 bg-primary/10 text-primary hover:bg-primary/20"
          onClick={() => setGuideOpen(true)}
        >
          <BookOpen className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
          Advanced Setup Guide
        </Button>
      </div>

      <SyncServerGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onAskHermes={onAskHermes}
      />
    </div>
  );
}
