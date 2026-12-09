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

Valdorian Desk brings your daily work into one fast, private desktop app — no cloud account, no subscription, and no telemetry. Everything lives on your machine in a single local SQLite database.

Whether you want a clean kanban board, a distraction-free Markdown studio, a structured book-study room, or a command center for your own **Hermes** AI agents over localhost, LAN, Tailscale, or NetBird, Valdorian Desk keeps every room one click away.

---

## Rooms & Highlights

| Room | What It Does |
| --- | --- |
| **Home (`Aegis`)** | Daily command overview showing active boards, today's focus queue, calendar agenda, recent writing drafts, reading progress, and live agent gateway status. |
| **Focus (`Vigil`)** | Deep-work timer, daily focus checklist, ambient soundscape mixer, and system media playback controls — with an always-available status bar widget. |
| **Boards (`Strategium`)** | Multi-board kanban with drag-and-drop columns and cards, swimlanes, recurrence, date/time scheduling, calendar integration, card history, and archive-before-delete. |
| **Lyceum (`Scriptorium`)** | Multi-pane Markdown writing studio powered by CodeMirror 6 (Live Preview, Read, and Split modes), mountable local Markdown/Obsidian vaults, lossless YAML frontmatter, snapshots, and a docked Research Browser. |
| **Library (`Athenaeum`)** | Local EPUB, PDF, and Markdown bookshelf (plus optional Calibre-Web integration) paired with an Adler-inspired analytical reading rail (X-Ray timer, Four Questions, Terms, Arguments, Return Pins, Recall Check, and Markdown dossier export). |
| **Conclave (`Chat`) & Agent Drawer** | Multi-agent console and slide-over Agent Drawer supporting OpenAI-compatible **Hermes** gateways (`:8642`), live reasoning streams, tool pills, and per-room agent handoffs. |
| **Embedded Desk MCP (`:14210`)** | 72 local MCP tools across Boards, Calendar, Focus, Writer, Library, and Conclave — with 1-click Local Hermes auto-connect, 5-minute Quick Connect pairing for remote Tailscale/NetBird agents, and in-app approval dialogs before any delete. |

---

## Local-First Privacy & Security

- **Zero telemetry, zero cloud lock-in:** Your SQLite database (`focus.db`), notes, reading annotations, and preferences stay in your OS app data directory (`~/.local/share/valdorian.desk/` on Linux, `~/Library/Application Support/valdorian.desk/` on macOS, `%APPDATA%\valdorian.desk\` on Windows).
- **Private-by-default networking:** Embedded Desk MCP binds strictly to `127.0.0.1` and optionally one private mesh VPN IP (Tailscale / NetBird — never `0.0.0.0`).
- **Sanitized diagnostics:** Built-in diagnostics and issue report exports automatically scrub OS home paths, private/mesh IPs, URL credentials, cookies, and API tokens before copying.
- **Ed25519 signed updates:** Release builds are signed and verified against the pinned public key in `src-tauri/tauri.conf.json`.

See [SECURITY.md](SECURITY.md) for the full threat model and vulnerability reporting instructions.

---

## Quickstart (Development)

### Prerequisites
- [Bun](https://bun.sh/) (v1.1+)
- [Rust](https://rustup.rs/) (stable toolchain)
- Tauri v2 OS dependencies ([Linux / macOS / Windows guide](https://v2.tauri.app/start/prerequisites/))

### Run Locally
```bash
bun install
bun run tauri dev
```

### Run Tests & Security Checks
```bash
# Frontend unit tests & production bundle
bun test
bun run build

# Rust core & Tauri host tests
cargo test --manifest-path core/Cargo.toml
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
