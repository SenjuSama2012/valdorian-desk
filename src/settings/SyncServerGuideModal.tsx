import { useEffect, useRef, useState } from "react";
import { Check, Copy, MessageSquare, Server, ShieldCheck, Terminal, X } from "lucide-react";
import { Button } from "../components/ui/button";
import { DISMISS_PRIORITY, useDismissLayer } from "../hooks/use-global-shortcuts";
import {
  buildSyncServerDockerSnippet,
  buildSyncServerHermesPrompt,
} from "./accountSecurityModel";

type GuideTab = "linux" | "proxmox" | "desktop" | "network";
type LinuxDistro = "omarchy" | "ubuntu" | "fedora";

type SyncServerGuideModalProps = {
  open: boolean;
  onClose: () => void;
  onAskHermes?: (prompt: string) => void;
};

const DISTRO_INSTALL: Record<
  LinuxDistro,
  { label: string; subtitle: string; installCmd: string; runCmd: string; note?: string }
> = {
  omarchy: {
    label: "Omarchy / Arch",
    subtitle: "Arch Linux & Omarchy desktops or servers",
    installCmd: [
      "sudo pacman -S --needed git docker docker-compose",
      "sudo systemctl enable --now docker",
      'sudo usermod -aG docker "$USER"',
      "# Log out & back in (or run `newgrp docker`) so your user can run docker without sudo",
    ].join("\n"),
    runCmd: buildSyncServerDockerSnippet(),
  },
  ubuntu: {
    label: "Ubuntu / Debian / Linux Mint",
    subtitle: "APT-based Linux desktops and home servers",
    installCmd: [
      "sudo apt-get update",
      "sudo apt-get install -y git docker.io docker-compose-v2",
      "sudo systemctl enable --now docker",
      'sudo usermod -aG docker "$USER"',
      "# Log out & back in (or run `newgrp docker`) so your user can run docker without sudo",
    ].join("\n"),
    runCmd: buildSyncServerDockerSnippet(),
  },
  fedora: {
    label: "Fedora / Bazzite",
    subtitle: "Fedora Workstation, Server, and immutable Fedora (Bazzite / Silverblue)",
    installCmd: [
      "# Standard Fedora:",
      "sudo dnf install -y git docker-cli docker-compose moby-engine",
      "sudo systemctl enable --now docker",
      'sudo usermod -aG docker "$USER"',
    ].join("\n"),
    runCmd: buildSyncServerDockerSnippet(),
    note: "On immutable Fedora (Bazzite / Silverblue), Podman is already pre-installed — you can run `podman compose up -d` in `valdorian-desk/sync-server/deploy` instead of installing Docker.",
  },
};

const PROXMOX_SYSTEMD_CMD = [
  "# Inside a fresh Debian/Ubuntu LXC (unprivileged works cleanly — no Docker nesting needed!):",
  "apt-get update && apt-get install -y git curl build-essential",
  "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y",
  'source "$HOME/.cargo/env"',
  "git clone https://github.com/SenjuSama2012/valdorian-desk.git",
  "cd valdorian-desk",
  "cargo build --release --manifest-path sync-server/Cargo.toml",
  "install -m 0755 sync-server/target/release/valdorian-sync /usr/local/bin/valdorian-sync",
  "install -m 0644 sync-server/deploy/valdorian-sync.service /etc/systemd/system/valdorian-sync.service",
  "systemctl daemon-reload && systemctl enable --now valdorian-sync",
  "# Read your auto-generated one-time owner bootstrap token:",
  "cat /var/lib/valdorian-sync/bootstrap.token",
].join("\n");

const PROXMOX_MESH_OVERRIDE = [
  "# To reach valdorian-sync over Tailscale or NetBird instead of loopback-only:",
  "systemctl edit valdorian-sync",
  "# Add these 3 lines (replace <YOUR_MESH_IP> with this LXC's Tailscale/NetBird IP):",
  "[Service]",
  "Environment=VALDORIAN_BIND_ADDR=<YOUR_MESH_IP>:8742",
  "Environment=VALDORIAN_TRUST_PROXY=false",
  "# Save, then reload:",
  "systemctl restart valdorian-sync",
].join("\n");

const CADDY_SNIPPET = [
  "# Caddyfile (automatic HTTPS via Let's Encrypt):",
  "sync.example.invalid {",
  "    request_body {",
  "        max_size 5MB",
  "    }",
  "    reverse_proxy 127.0.0.1:8742",
  "}",
].join("\n");

export function SyncServerGuideModal({
  open,
  onClose,
  onAskHermes,
}: SyncServerGuideModalProps) {
  const [tab, setTab] = useState<GuideTab>("linux");
  const [distro, setDistro] = useState<LinuxDistro>("omarchy");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useDismissLayer("sync-server-guide-modal", DISMISS_PRIORITY.blockingModal, open, onClose);

  useEffect(() => {
    if (open) {
      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      dialogRef.current?.focus();
      return;
    }
    if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  if (!open) {
    return null;
  }

  function copyBlock(id: string, text: string) {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => {
          setCopiedId((cur) => (cur === id ? null : cur));
        }, 2000);
      })
      .catch(() => undefined);
  }

  const activeDistro = DISTRO_INSTALL[distro];

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-guide-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 outline-none"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Server className="h-5 w-5 text-foreground" aria-hidden="true" />
            <div>
              <h2 id="sync-guide-title" className="text-base font-semibold text-foreground">
                Self-Hosted Sync Server Setup Guide
              </h2>
              <p className="text-xs text-muted-foreground">
                Own your encrypted sync server on your own computer, home server, Proxmox, or VPS.
              </p>
            </div>
          </div>
          <Button type="button" variant="ghost" size="sm" aria-label="Close guide" onClick={onClose}>
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
          {/* Recommended AI Path */}
          <div className="space-y-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span className="text-xs font-semibold text-foreground">
                  Recommended (Easiest): Let an AI Agent or Coding CLI Install It
                </span>
              </div>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                Preferred Path
              </span>
            </div>
            <p className="text-muted-foreground">
              Instead of wrestling with Docker or systemd manually, hand the pre-written install prompt to <strong className="text-foreground">Hermes</strong>, <strong className="text-foreground">Claude Code</strong>, <strong className="text-foreground">Codex</strong>, or any terminal AI assistant on the server where you want to host sync. It will install <code>valdorian-sync</code>, verify health, and hand you back a single copyable URL.
            </p>
            <div className="flex flex-wrap gap-2">
              {onAskHermes && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    onClose();
                    onAskHermes(buildSyncServerHermesPrompt());
                  }}
                >
                  <MessageSquare className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                  Ask Hermes to Deploy
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => copyBlock("ai-prompt", buildSyncServerHermesPrompt())}
              >
                {copiedId === "ai-prompt" ? (
                  <>
                    <Check className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Prompt Copied
                  </>
                ) : (
                  <>
                    <Copy className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Copy Prompt for Any AI CLI
                  </>
                )}
              </Button>
            </div>
          </div>

          {/* Platform Tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-border pb-3">
            {(
              [
                { id: "linux", label: "Linux (Docker)" },
                { id: "proxmox", label: "Proxmox LXC" },
                { id: "desktop", label: "Windows / macOS" },
                { id: "network", label: "Connecting Devices (VPN & HTTPS)" },
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={tab === item.id ? "default" : "outline"}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </Button>
            ))}
          </div>

          {/* TAB 1: Linux */}
          {tab === "linux" && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <p className="font-medium text-foreground">Pick your Linux distribution:</p>
                <div className="flex flex-wrap gap-1.5">
                  {(["omarchy", "ubuntu", "fedora"] as const).map((d) => (
                    <Button
                      key={d}
                      type="button"
                      size="sm"
                      variant={distro === d ? "secondary" : "ghost"}
                      onClick={() => setDistro(d)}
                    >
                      {DISTRO_INSTALL[d].label}
                    </Button>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground">{activeDistro.subtitle}</p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">Step 1 — Install Git &amp; Docker</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock(`install-${distro}`, activeDistro.installCmd)}
                  >
                    {copiedId === `install-${distro}` ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {activeDistro.installCmd}
                </pre>
                {activeDistro.note && (
                  <p className="rounded-md border border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground">
                    <strong className="text-foreground">Tip:</strong> {activeDistro.note}
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">
                    Step 2 — Clone, Start Sync Server &amp; Read Bootstrap Token
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock("linux-run", activeDistro.runCmd)}
                  >
                    {copiedId === "linux-run" ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {activeDistro.runCmd}
                </pre>
                <p className="text-[11px] text-muted-foreground">
                  Docker compiles <code>valdorian-sync</code> automatically inside the container (takes ~1–2 minutes the first time), creates an isolated data volume, and auto-generates your secrets on port <code>8742</code>. To test on this same computer, use <code>http://127.0.0.1:8742</code>. To sync other devices, see the <strong className="text-foreground">Connecting Devices</strong> tab.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: Proxmox LXC */}
          {tab === "proxmox" && (
            <div className="space-y-4">
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
                <p className="font-semibold text-foreground">
                  Best Practice on Proxmox: Bare-Metal Systemd inside an Unprivileged LXC
                </p>
                <p className="text-muted-foreground">
                  Running Docker inside an unprivileged Proxmox LXC often hits nesting/AppArmor/network headaches (requiring <code>nesting=1</code>, <code>keyctl=1</code>, or falling back to a privileged LXC or full Linux VM). Because <code>valdorian-sync</code> is a single self-contained Rust binary with SQLite, running it directly via systemd in a tiny <strong>unprivileged</strong> Debian/Ubuntu LXC (512 MB RAM, 2 GB disk) is cleaner, faster, and avoids Docker altogether.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">
                    Option 1 (Recommended) — Unprivileged LXC + Systemd
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock("proxmox-systemd", PROXMOX_SYSTEMD_CMD)}
                  >
                    {copiedId === "proxmox-systemd" ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {PROXMOX_SYSTEMD_CMD}
                </pre>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">
                    Bind to NetBird / Tailscale IP (Optional — skips reverse proxy)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock("proxmox-mesh", PROXMOX_MESH_OVERRIDE)}
                  >
                    {copiedId === "proxmox-mesh" ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {PROXMOX_MESH_OVERRIDE}
                </pre>
              </div>

              <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3 text-[11px] text-muted-foreground">
                <p className="font-semibold text-foreground">
                  Option 2 — Prefer Docker on Proxmox?
                </p>
                <p>
                  For Docker on Proxmox, a lightweight <strong>Ubuntu/Debian VM</strong> is the cleanest path (full kernel isolation, zero LXC AppArmor/overlayfs quirks). If you use a Docker LXC instead: enable <strong>Nesting</strong> (<code>nesting=1</code>) and <strong>keyctl</strong> (<code>keyctl=1</code>) under LXC Options → Features on unprivileged containers — or use a privileged LXC if your network/storage bridge requires it — then follow the <strong>Linux (Docker)</strong> tab.
                </p>
              </div>
            </div>
          )}

          {/* TAB 3: Windows / macOS */}
          {tab === "desktop" && (
            <div className="space-y-4">
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
                <p className="font-semibold text-foreground">Windows 10/11 &amp; macOS (Docker Desktop)</p>
                <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                  <li>
                    Install <strong className="text-foreground">Docker Desktop</strong> (from docker.com) and make sure it is open and running.
                  </li>
                  <li>
                    Install <strong className="text-foreground">Git</strong> (on macOS, running <code>git</code> in Terminal prompts Apple&apos;s installer automatically; on Windows, install Git for Windows).
                  </li>
                  <li>
                    Open <strong className="text-foreground">PowerShell</strong> (Windows) or <strong className="text-foreground">Terminal</strong> (macOS) and run the commands below:
                  </li>
                </ol>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">Clone, Start &amp; Read Bootstrap Token</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock("desktop-run", buildSyncServerDockerSnippet())}
                  >
                    {copiedId === "desktop-run" ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {buildSyncServerDockerSnippet()}
                </pre>
                <p className="text-[11px] text-muted-foreground">
                  Note: Your Sync Server only syncs while the computer hosting it is awake. For 24/7 sync across a desktop and laptop, hosting on an always-on home server, Raspberry Pi, Proxmox LXC, or small VPS is ideal.
                </p>
              </div>
            </div>
          )}

          {/* TAB 4: Connecting Devices */}
          {tab === "network" && (
            <div className="space-y-4">
              <div className="space-y-1.5 rounded-lg border border-border bg-muted/40 p-3">
                <p className="font-semibold text-foreground">
                  Why does it bind to 127.0.0.1:8742 by default?
                </p>
                <p className="text-muted-foreground">
                  Safety first (fail-closed): <code>valdorian-sync</code> never exposes plain HTTP to the public internet by default. To connect your desktop and laptop, pick one of the two safe paths below:
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center gap-2">
                  <Terminal className="h-4 w-4 text-foreground" aria-hidden="true" />
                  <h3 className="font-semibold text-foreground">
                    Path A (Easiest): Private Mesh VPN (Tailscale or NetBird)
                  </h3>
                </div>
                <p className="text-muted-foreground">
                  Zero open router ports and no domain name needed. Install Tailscale or NetBird on your Sync Server and your devices, bind <code>valdorian-sync</code> to that server&apos;s mesh IP (<code>&lt;mesh-ip&gt;:8742</code> with <code>VALDORIAN_TRUST_PROXY=false</code>), and in Valdorian Desk check <em>&ldquo;Allow plain http:// for this local, LAN, or Tailscale/NetBird mesh host&rdquo;</em>. All traffic stays encrypted inside your WireGuard mesh tunnel.
                </p>
              </div>

              <div className="space-y-2 rounded-lg border border-border bg-card p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-semibold text-foreground">
                    Path B (Public Domain): Reverse Proxy with HTTPS (Caddy, Traefik, Nginx Proxy Manager)
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyBlock("caddy", CADDY_SNIPPET)}
                  >
                    {copiedId === "caddy" ? (
                      <>
                        <Check className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="mr-1 h-3 w-3" aria-hidden="true" />
                        Copy Caddyfile
                      </>
                    )}
                  </Button>
                </div>
                <p className="text-muted-foreground">
                  Keep <code>valdorian-sync</code> bound to <code>127.0.0.1:8742</code> with <code>VALDORIAN_TRUST_PROXY=true</code>, and point <strong className="text-foreground">Caddy</strong>, <strong className="text-foreground">Traefik</strong>, or <strong className="text-foreground">Nginx Proxy Manager</strong> at <code>127.0.0.1:8742</code> with a 5 MB max request body size. Then paste <code>https://your-sync-domain</code> into Valdorian Desk.
                </p>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground">
                  {CADDY_SNIPPET}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border px-6 py-3">
          <span className="text-[11px] text-muted-foreground">
            All sync payloads are encrypted on your device before leaving — your server only sees opaque ciphertext.
          </span>
          <Button type="button" size="sm" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
