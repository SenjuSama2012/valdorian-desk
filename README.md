<div align="center">
  <img src="src-tauri/icons/512x512.png" alt="Valdorian Desk Emblem" width="128" height="128" />
  <h1>Valdorian Desk</h1>
  <p><strong>A local-first desktop workspace for focus, boards, writing, deep reading, and self-hosted AI agents.</strong></p>

  <p>
    <a href="https://github.com/SenjuSama2012/valdorian-desk/actions/workflows/security.yml">
      <img src="https://img.shields.io/github/actions/workflow/status/SenjuSama2012/valdorian-desk/security.yml?branch=main&label=CI%20%26%20Security&style=flat-square" alt="CI & Security" />
    </a>
    <a href="https://github.com/SenjuSama2012/valdorian-desk/releases">
      <img src="https://img.shields.io/github/v/release/SenjuSama2012/valdorian-desk?style=flat-square&label=Release" alt="Latest Release" />
    </a>
    <a href="LICENSE">
      <img src="https://img.shields.io/github/license/SenjuSama2012/valdorian-desk?style=flat-square" alt="MIT License" />
    </a>
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&logo=tauri&logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/Rust-SQLite-DEA584?style=flat-square&logo=rust&logoColor=black" alt="Rust & SQLite" />
  </p>

  <p>
    <a href="https://github.com/SenjuSama2012/valdorian-desk/wiki">Wiki</a> ·
    <a href="https://github.com/SenjuSama2012/valdorian-desk/wiki/Hermes-and-MCP-Setup">Hermes &amp; MCP Guide</a> ·
    <a href="https://github.com/SenjuSama2012/valdorian-desk/wiki/Architecture">Architecture</a> ·
    <a href="SECURITY.md">Security Policy</a>
  </p>
</div>

---

## What Is Valdorian Desk?

Valdorian Desk brings your daily work, writing, reading, and planning into one fast, private desktop app — no cloud account, no subscription, and no telemetry. Everything lives on your machine in a single local SQLite database, with optional end-to-end encrypted sync through your own self-hosted sync server.

Whether you want a calm daily focus room, a multi-board Kanban workspace, a calendar with proportional time blocks, an Obsidian-friendly Markdown studio, a structured book-study room, or a command center for your own **Hermes** AI agents over localhost, LAN, Tailscale, or NetBird, Valdorian Desk keeps every room one click (or `Ctrl+K`) away.

---

## Rooms & Everyday Highlights

| Room | What It Does |
| --- | --- |
| **Home (`Aegis`)** | Daily command overview with your Smart Next-Up countdown, inline priority & quick-complete board tasks, today's focus queue, calendar agenda, Pinned Scratchpad (promote to a card or draft), reading progress, and live agent gateway status. |
| **Focus (`Vigil`)** | Auto-cycling Pomodoro & Flow Stopwatch timer, drag-reorderable daily focus checklist with sitting estimates, 6-layer ambient soundscape mixer with Auto-Duck, persistent audiobook deck, and system media & PipeWire audio output controls in the bottom status bar. |
| **Boards (`Strategium`)** | Multi-board Kanban with Board Groups, 8 built-in & custom templates, visual Edit Columns & template merging, grouped Transfer-to-Board, up to 5 co-assignees per card (people + Hermes agents), swimlanes, recurrence, calendar scheduling, activity history, and archive-before-delete. |
| **Calendar (`Chronicle`)** | Month, Week, and Day views with proportional timed event blocks (`30m`–`3h`), mini-month indicator dots, natural-language quick-add (and `Ctrl+K` `+ ...` capture), and an unscheduled Board Cards time-blocking tray. |
| **Lyceum (`Scriptorium`)** | Multi-pane Markdown studio powered by CodeMirror 6 (Live Preview, Read, and Source modes), `[` / `[[` auto-pairing & wiki-links with backlinks, drag-reorderable Outline headings, mountable local Markdown/Obsidian vaults with live file watching, per-draft word goals, Axiom/Decision templates, Feynman Teach-Back, and a docked Research Browser. |
| **Library (`Athenaeum`)** | Local EPUB, PDF (with Two-Page Spread & native Table of Contents drawer), and Markdown bookshelf plus optional Calibre-Web browsing, paired with an Adler-inspired Reading Coach, clickable audiobook timestamps (`Alt+B`), Quote-to-Lyceum, Syntopical Roundtable, and spaced-repetition Mastery Drills. |
| **Conclave (`Chat`) & Agent Drawer** | Multi-agent console and slide-over Agent Drawer (`Ctrl+J`) for OpenAI-compatible **Hermes** gateways (`:8642`), host-grouped agents, live reasoning traces, inline tool approvals, parallel Council critiques, and room-aware handoffs. |
| **Desk Field Manual (`F1`) & Ultrawide Studio** | Built-in searchable handbook for every room with automatic "What's New" badges and plain-language Release History, Global App Zoom (`80%–150%` via `Ctrl+=`/`Ctrl+-`/`Ctrl+0`), and Ultrawide Studio Mode for wide monitors. |
| **Embedded Desk MCP (`:14210`)** | **85** local MCP tools across Boards (multi-assignees, Kanban mirroring, cross-board transfers), Calendar (including event durations), Focus (including drag-order syncing), Lyceum, Library, and Conclave — with 1-click Local Hermes connect, 5-minute remote Quick Connect pairing, per-agent trust tiers, and in-app approval dialogs before any delete. |

---

## Local-First Privacy, E2EE Sync & Security

- **Zero telemetry, zero cloud lock-in:** Your SQLite database (`focus.db`), notes, reading annotations, and preferences stay in your OS app data directory (`~/.local/share/valdorian.desk/` on Linux, `~/Library/Application Support/valdorian.desk/` on macOS, `%APPDATA%\valdorian.desk\` on Windows).
- **Optional Self-Hosted E2EE Sync:** Sync across your own devices using the companion `valdorian-sync` server. Records are sealed with client-side end-to-end encryption before leaving your machine, using a Recovery Key stored in your OS keychain — the server only stores opaque encrypted envelopes.
- **Local App Lock:** Protect your Desk with a local passcode that locks all rooms, IPC commands, and background watchers until unlocked.
- **Private-by-default networking:** Embedded Desk MCP binds strictly to `127.0.0.1` and optionally one private mesh VPN IP (Tailscale / NetBird — never `0.0.0.0`), with least-privilege per-agent SHA-256 tokens (`Standard`, `Boards & Calendar Only`, or `Read-Only`).
- **Sanitized diagnostics:** Built-in diagnostics and issue report exports automatically scrub OS home paths, private/mesh IPs, URL credentials, cookies, and API tokens before copying.
- **Ed25519 signed updates:** Release builds are signed and verified against the pinned public key in `src-tauri/tauri.conf.json`.

See [SECURITY.md](SECURITY.md) for the full threat model and vulnerability reporting instructions.

---

## Install & Quickstart

### Pre-Built Desktop Releases
Download the latest signed release (Linux AppImage / macOS / Windows) from the [Releases](https://github.com/SenjuSama2012/valdorian-desk/releases) page. On Linux with NVIDIA + Wayland, GPU acceleration is enabled by default; if an older driver hits webview issues, you can toggle **Settings → Diagnostics → Linux Compatibility Mode**.

### Build & Run from Source

#### Prerequisites
- [Bun](https://bun.sh/) (v1.1+)
- [Rust](https://rustup.rs/) (stable toolchain)
- Tauri v2 OS dependencies ([Linux / macOS / Windows guide](https://v2.tauri.app/start/prerequisites/))

#### Run Locally
```bash
bun install
bun run tauri dev
```

#### Run Tests & Security Checks
```bash
# Frontend unit tests & production bundle
bun test
bun run build

# Rust core, sync-server & Tauri host tests
cargo test --manifest-path core/Cargo.toml
cargo test --manifest-path sync-server/Cargo.toml
cargo test --manifest-path src-tauri/Cargo.toml --lib

# Full-tree secret & privacy leak check
node scripts/pre-push-leak-check.mjs --full-tree --check-identity
```

---

## Runtime Configuration

All optional integrations can be configured directly inside **Settings** (or via environment variables):

| Variable | Purpose | Default |
| --- | --- | --- |
| `HERMES_API_BASE` | Primary OpenAI-compatible Hermes gateway URL | `http://127.0.0.1:8642` |
| `HERMES_ENV_PATH` | Path to `.env` containing `API_SERVER_KEY` | `~/.hermes/.env` |
| `VALDORIAN_CALIBRE_URL` | Optional Calibre-Web base URL for Library | *(empty — configure in Settings)* |

---

## Documentation & Wiki

- **[Wiki Home](https://github.com/SenjuSama2012/valdorian-desk/wiki)** — Guided overview and room walkthroughs
- **[Hermes & Desk MCP Setup](https://github.com/SenjuSama2012/valdorian-desk/wiki/Hermes-and-MCP-Setup)** — Local 1-click connect and remote Tailscale/NetBird Quick Connect pairing
- **[Architecture](https://github.com/SenjuSama2012/valdorian-desk/wiki/Architecture)** — Rust `focus-core`, Tauri host, React glass, and embedded MCP server design
- **[Security & Privacy](https://github.com/SenjuSama2012/valdorian-desk/wiki/Security-and-Privacy)** — Local-first threat model and controls

---

## Acknowledgments

Built with [Tauri v2](https://v2.tauri.app/), [Rust](https://www.rust-lang.org/), [SQLite](https://www.sqlite.org/), [React](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/), [shadcn/ui](https://ui.shadcn.com/), [CodeMirror 6](https://codemirror.net/), and [Lucide Icons](https://lucide.dev/).

---

## License

MIT — see [LICENSE](LICENSE).
