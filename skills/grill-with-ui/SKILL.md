---
name: grill-with-ui
description: Local browser Card UI transport for design interviews and batched Goldfish approvals. Zero-dependency Node server with blocking wait mode, strict timeouts, session listing/resume, and atomic JSON patching.
---

# Grill with UI

Transport layer for running structured question rounds in a local browser card interface instead of a cramped terminal. `grill-with-ui` is the **Card UI interview transport** (not an application-UI design skill — use `grill-with-docs` + `prototype` to design an app's window or UI). `page.html`, `server.mjs`, and `monitor.mjs` live inside this skill directory so installing `skills/` into any repo makes the UI immediately available.

All commands below work identically from any target repo root using `skills/grill-with-ui/`.

## 1. Start a Session

```sh
node skills/grill-with-ui/server.mjs new --topic "Short topic" --intent "Why this session" --doc "docs/design.md"
```

Prints JSON: `{ "session": "<dir>", "id": "...", "topic": "..." }`.

## 2. Serve & Listen (Two Modes)

### Mode A — Wait Mode (Recommended Default · Works in Every Harness)
Start `serve --detach` (it prints `{"type":"ready","url":"http://127.0.0.1:<port>/",...}` and exits cleanly; add `--open` to best-effort launch the browser), give the user the URL **and immediately print the `--copy` unlock-key command right below it in chat** (never paste the raw secret into chat or append it to the URL), publish Round 1 with `patch`, then block on `wait`:

```sh
node skills/grill-with-ui/server.mjs serve --session <dir> --detach
node skills/grill-with-ui/server.mjs patch --session <dir> < round1.json
node skills/grill-with-ui/server.mjs wait --session <dir> --timeout 600
```

**Non-Negotiable Harness Wait Rule:** After **every** `patch`, you **must** immediately launch `wait` (or already have `monitor.mjs` running) before ending your turn so the live **Listener Heartbeat** pill (`GET /listener`) stays green (`Agent listening`). Never tell the user to come back to chat to poke you after clicking **Send to agent**.

**Mandatory Unlock Key Handoff (Non-Negotiable):** Whenever **any** `grill-with-ui` browser session is opened or resumed, print this copy-pasteable code block in chat right below `http://127.0.0.1:<port>/` and direct the user to run it in their terminal (or open the harness terminal pane where supported):

```sh
node skills/grill-with-ui/server.mjs token --session <dir> --copy
```

* `--copy` copies the session secret straight to the OS clipboard (`wl-copy`, `xclip`, `xsel`, `pbcopy`, or `clip`) without echoing the secret to stdout or stderr, and prints: `Session key copied to your clipboard — paste it into the Card UI in your browser.`
* Without `--copy`, `token --session <dir>` prints the raw token (preserved for scripts and headless environments).

* `wait` exits `0` and prints every unhandled `send` event as NDJSON once the user clicks **Send to agent**.
* If `--timeout` seconds elapse (default `600`, overridable via `GRILL_WAIT_TIMEOUT`), `wait` prints `{"type":"timeout",...}` and exits `124`.
* If the background `serve` process dies while `wait` is listening, `wait` prints `{"type":"server_gone",...}` and exits `2`.
* **Strict timeout rule:** A timeout is **never** an answer or approval. Never silently pick the recommended option; prompt the user in chat or resume when they return.
* Note: when `GRILL_AGENT_CMD` is unset in Mode A, `serve` emits an informational `{"type":"warning","message":"no agent configured..."}` JSON line on its own stdout on each Send — that is expected and harmless when using `wait`.

### Mode B — Persistent Monitor Mode (Harnesses with Background Event Hooks)
```sh
node skills/grill-with-ui/monitor.mjs --session <dir>
```

`monitor.mjs` launches `server.mjs`, copies each Send to `<session>/wake.jsonl`, and reprints the NDJSON line. If `GRILL_AGENT_CMD` is set, `server.mjs` runs hooks **sequentially**, pipes the Send JSON to stdin with `GRILL_SESSION=<dir>` in `env`, and redirects hook stdout to stderr so NDJSON output stays clean.

## 3. Publish Rounds & `patch` Contract

Never hand-edit `state.json`. Always update via `patch` on stdin (serialized by a session lockfile).

**Round 1 example (`handled` starts at `0` — NEVER set `handled: 1` before receiving `seq: 1`):**

```sh
node skills/grill-with-ui/server.mjs patch --session <dir> <<'JSON'
{
  "agent": { "status": "waiting", "handled": 0 },
  "note": "",
  "terms": [{ "term": "Frontier", "def": "Questions whose prerequisites are settled.", "avoid": ["backlog"] }],
  "questions": [{
    "id": "q1",
    "round": 1,
    "title": "Decision title?",
    "body": "Concise context.",
    "level": "careful",
    "levelReason": "high stakes, hard to reverse",
    "options": [
      { "k": "A", "text": "Option A", "ratings": { "ux": "good", "correct": "good", "risk": "mixed", "cost": "good" } },
      { "k": "B", "text": "Option B", "ratings": { "ux": "mixed", "correct": "good", "risk": "poor", "cost": "good" } }
    ],
    "rec": { "option": "A", "why": "Short rationale." }
  }]
}
JSON
```

**Schema & merge rules enforced by `server.mjs`:**
* **New questions** require `id` (unique string), `title` (non-empty string), `round` (positive integer `>= 1`), and `rec` (object `{ "option": "A", "why": "..." }`, even when `level: "yours"`).
* **Upserts:** `questions` merge by `id`; `terms` upsert by `term`. Setting a field to `null` deletes it (except `agent` cannot be deleted; `agent.handled: null` resets to `0`).
* **Threads:** Patching `thread: [{ "who": "you", "text": "..." }, { "who": "agent", "text": "..." }]` on an existing question **appends** to its discussion array. Because `POST /send` writes only to `events.jsonl`, echo the user's `thread` action (`"who": "you"`) before your `"who": "agent"` reply so both appear in the Discussion sidebar.
* **UI-rendered fields:**
  * `level`: `skim`, `check`, `careful`, `yours`.
  * `status`: `open`, `answered`, `deferred`, `reopened`.
  * `multiSelect`: optional boolean (`true` displays `"Pick one or more"`, toggles options in `q.options` order, and sends `kind: "options"` with `options: [...]`).
  * `rec`: `{ "option": "A", "why": "..." }` or multi-option `{ "options": ["A", "C"], "why": "..." }`.
  * **Inline Markdown (`markdown.mjs`):** question `body`, option `text`, recommendation `why`, `thread` messages, and `Terms` `def` support `` `code` ``, `**bold**`, `*italic*` (`_` stays literal for `snake_case`), and `http(s)://` links only via a linear `O(n)` escape-first tokenizer.
  * **4 Curated OKLCH Palettes:** `Senju Editorial` (default light/dark), `Imperial Slate`, `Archival Ivory`, and `Phosphor Foundry` — persisted under `localStorage` (`grill-senju-palette` + `grill-senju-theme`) with zero external CDN requests.
  * `ratings` (on axes `ux`, `correct`, `risk`, `cost`): `good`, `mixed`, `poor`, `na` (fixed 4-column grid in canonical `state.axes` order; `"na"` renders an invisible spacer).
  * `preview` (optional interactive OpenUI Preview):
    ```json
    "preview": {
      "format": "openui",
      "defaultVariant": "A",
      "variants": [
        { "k": "A", "label": "Split Sidebar", "code": "SplitLayout(sidebar=NavList([\"Overview\",\"Sessions\"]), main=Stack([Header(\"Workspace\"), Stat(\"Active\", 3)]))" },
        { "k": "B", "label": "Top KPI + Table", "code": "Stack([MetricRow([Stat(\"Active\", 12)]), DataTable(cols=[\"Spec\",\"Stage\"], rows=[[\"openui\",\"TP1\"]])])" }
      ]
    }
    ```
    * `page.html` lazy-loads `/assets/openui-preview.bundle.js` (zero-dependency Shadow DOM renderer) **only** when a question includes `preview.format === "openui"`.
    * Switching preview tabs (`A`/`B`/`C`, or fullscreen **Expand**) is decoupled from selecting an answer; clicking **Pick Option `<k>`** stages that option, and clicking an option row focuses its matching preview tab.
    * Supported primitives: `SplitLayout`, `Stack`, `Row`, `Grid`, `Card`, `CommandShell`, `Header`, `NavList`, `Tabs`/`Tab`, `MetricRow`, `Stat`, `DataTable`, `Badge`, `Alert`, `Text`, `EmptyState`, `Form`, `Input`, `CommandInput`, `Select`, `Button` (plus structural wireframe boxes for any unknown component name).
    * Malformed syntax or missing bundle degrades gracefully to a non-blocking warning banner + raw `OpenUI Lang` source view without blocking the interview.
  * `answer`: `{ "option": "A" }` highlights the chosen option in green (`.chosen`), or `{ "text": "Custom answer" }` renders a green "Recorded answer" box for free-text responses.
  * `agent.status`: `"working"` disables the Send button while the agent thinks; `"waiting"` re-enables it.
  * `note`: top-level string shown in a top banner when non-empty.

## 4. Incoming `send` Event Schema

Each line printed by `wait` / `pending` / `monitor.mjs` has the shape:

```json
{
  "type": "send",
  "seq": 1,
  "at": "2026-12-06T19:00:00.000Z",
  "session": "/path/to/session",
  "actions": [
    { "type": "answer", "q": "q1", "kind": "accept", "option": "A" },
    { "type": "answer", "q": "q2", "kind": "option", "option": "B" },
    { "type": "answer", "q": "q2m", "kind": "options", "options": ["A", "C"] },
    { "type": "answer", "q": "q3", "kind": "text", "text": "Custom answer" },
    { "type": "deeper", "q": "q1", "text": "Optional context" },
    { "type": "thread", "q": "q1", "text": "Follow-up question" },
    { "type": "defer", "q": "q4" },
    { "type": "reopen", "q": "q1" }
  ]
}
```

After processing Send `seq: N`, include `"agent": { "handled": N, "status": "waiting" }`, update answered questions (`"status": "answered"`, `"answer": { "option": "..." }`, `{ "options": ["..."] }`, or `{ "text": "..." }`), handle `defer` (`"status": "deferred"`), `reopen` (`"status": "reopened"`, `"answer": null`), and `deeper` (append a pros/cons/trade-offs breakdown into `q.thread` and keep the question open), and append any thread replies in your next `patch`. Then **immediately restart `wait`** (unless `monitor.mjs` is running) before ending your turn.

## 5. Lifecycle, Resume & Inspection Commands

* **Stop a running server cleanly:** `node skills/grill-with-ui/server.mjs stop --session <dir>`
* **List sessions (for resume):** `node skills/grill-with-ui/server.mjs list`
* **Inspect unhandled Sends:** `node skills/grill-with-ui/server.mjs pending --session <dir>`
* **Get live URL (verifies PID liveness):** `node skills/grill-with-ui/server.mjs url --session <dir>`
* **Copy session unlock key to clipboard (preferred):** `node skills/grill-with-ui/server.mjs token --session <dir> --copy`
* **Print raw session unlock key (headless/scripts):** `node skills/grill-with-ui/server.mjs token --session <dir>`

## 6. Chat Parity Rule

Always mirror every question, lettered option, and recommendation in the chat transcript as well as the Card UI, so the conversation stays readable and answerable from either surface.
