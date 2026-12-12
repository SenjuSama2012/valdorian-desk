#!/usr/bin/env node
// Grill with Senju. One process per grill. Plain node:http, no dependencies.
//
//   node skills/grill-with-ui/server.mjs new --topic T [--intent I] [--doc P]
//   node skills/grill-with-ui/server.mjs serve --session DIR [--port N]
//   node skills/grill-with-ui/server.mjs stop --session DIR
//   node skills/grill-with-ui/server.mjs patch --session DIR          (JSON patch on stdin)
//   node skills/grill-with-ui/server.mjs wait --session DIR [--timeout SEC]
//   node skills/grill-with-ui/server.mjs pending --session DIR
//   node skills/grill-with-ui/server.mjs list
//   node skills/grill-with-ui/server.mjs url --session DIR
//
// serve prints one JSON line per Send on stdout so a Monitor can wake the agent.
// wait blocks until a Send past agent.handled arrives (or times out cleanly).
// state.json is the agent's. events.jsonl is the page's.

import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PAGE = path.join(HERE, "page.html");
const ASSETS_DIR = path.join(HERE, "assets");

process.stdout.on("error", (err) => {
  if (!err || err.code !== "EPIPE") throw err;
});

function fallbackRoot() {
  const suffix = typeof process.getuid === "function" ? String(process.getuid()) : "local";
  return path.join(os.tmpdir(), "grill-with-senju-" + suffix);
}

function ensureOwnedDir(dirPath) {
  let st = null;
  try {
    st = fs.lstatSync(dirPath);
  } catch (err) {
    if (!err || err.code !== "ENOENT") {
      die("cannot inspect session directory " + dirPath + ": " + (err && err.message ? err.message : String(err)));
    }
  }
  if (st) {
    if (!st.isDirectory() || st.isSymbolicLink()) {
      die("refusing unsafe session directory (symlink or non-directory): " + dirPath);
    }
    if (typeof process.getuid === "function" && st.uid !== process.getuid()) {
      die("refusing session directory owned by another user: " + dirPath);
    }
    try {
      fs.chmodSync(dirPath, 0o700);
    } catch { /* ignore on filesystems without POSIX chmod */ }
  } else {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
}

function resolveHome(create = true) {
  if (process.env.GRILL_HOME) {
    const dir = path.resolve(process.env.GRILL_HOME);
    if (create) fs.mkdirSync(path.join(dir, "sessions"), { recursive: true, mode: 0o700 });
    return dir;
  }
  const preferred = path.join(os.homedir(), ".grill-with-senju");
  const fallback = fallbackRoot();
  if (!create) return preferred;
  try {
    const pSess = path.join(preferred, "sessions");
    fs.mkdirSync(pSess, { recursive: true, mode: 0o700 });
    fs.accessSync(pSess, fs.constants.W_OK);
    return preferred;
  } catch {
    ensureOwnedDir(fallback);
    ensureOwnedDir(path.join(fallback, "sessions"));
    process.stderr.write("grill: ~/.grill-with-senju not writable; using " + fallback + " (set GRILL_HOME to override)\n");
    return fallback;
  }
}

function sessionRootsForList() {
  if (process.env.GRILL_HOME) return [path.join(path.resolve(process.env.GRILL_HOME), "sessions")];
  const preferred = path.join(os.homedir(), ".grill-with-senju", "sessions");
  const fallback = path.join(fallbackRoot(), "sessions");
  return preferred === fallback ? [preferred] : [preferred, fallback];
}

const argv = process.argv.slice(2);
const cmd = argv[0];

function hasFlag(name) {
  return argv.includes("--" + name);
}

function flag(name) {
  const key = "--" + name;
  const i = argv.indexOf(key);
  if (i === -1) return null;
  if (i + 1 >= argv.length) die(key + " requires a value");
  const val = argv[i + 1];
  if (val.startsWith("--")) die(key + " requires a value (got " + val + ")");
  return val;
}

function die(msg, code = 1) {
  process.stderr.write(msg.replace(/\n?$/, "\n"));
  process.exit(code);
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJsonAtomic(file, value) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, "." + path.basename(file) + "." + process.pid + "." + crypto.randomBytes(2).toString("hex") + ".tmp");
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
  fs.renameSync(tmp, file);
}

function withStateLock(lockFile, fn) {
  const deadline = Date.now() + 5000;
  let acquired = false;
  while (Date.now() < deadline) {
    try {
      const fd = fs.openSync(lockFile, "wx");
      fs.writeFileSync(fd, String(process.pid) + "\n");
      fs.closeSync(fd);
      acquired = true;
      break;
    } catch (err) {
      if (!err || err.code !== "EEXIST") throw err;
      try {
        const st = fs.statSync(lockFile);
        const raw = fs.readFileSync(lockFile, "utf8").trim();
        const ownerPid = /^\d+$/.test(raw) ? Number(raw) : 0;
        const staleByPid = ownerPid > 0 && !pidAlive(ownerPid);
        const staleByAge = Date.now() - st.mtimeMs > 10000;
        if (staleByPid || staleByAge) {
          fs.unlinkSync(lockFile);
          continue;
        }
      } catch { /* lock released concurrently */ }
      const sab = new SharedArrayBuffer(4);
      Atomics.wait(new Int32Array(sab), 0, 0, 20);
    }
  }
  if (!acquired) throw new Error("timed out acquiring state lock");
  try {
    return fn();
  } finally {
    try {
      const raw = fs.readFileSync(lockFile, "utf8").trim();
      if (raw === String(process.pid)) fs.unlinkSync(lockFile);
    } catch { /* ignore */ }
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (!err || err.code !== "EPERM") return false;
  }
  // On Linux, verify PID reuse hasn't assigned this pid to an unrelated or zombie process.
  try {
    const cmdlinePath = "/proc/" + pid + "/cmdline";
    if (fs.existsSync(cmdlinePath)) {
      const cmdline = fs.readFileSync(cmdlinePath, "utf8");
      if (!cmdline || !cmdline.includes("server.mjs")) return false;
    }
  } catch { /* ignore /proc permission errors */ }
  return true;
}

function sessionFiles(dir) {
  const root = path.resolve(dir);
  return {
    root,
    state: path.join(root, "state.json"),
    lock: path.join(root, ".state.lock"),
    events: path.join(root, "events.jsonl"),
    server: path.join(root, "server.json"),
    secret: path.join(root, "session.secret"),
    audit: path.join(root, "audit.jsonl"),
  };
}

function ensureSessionSecret(files) {
  if (fs.existsSync(files.secret)) {
    const existing = fs.readFileSync(files.secret, "utf8").trim();
    if (existing.length >= 32) {
      try { fs.chmodSync(files.secret, 0o600); } catch { /* ignore */ }
      return existing;
    }
  }
  const secret = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(files.secret, secret + "\n", { mode: 0o600 });
  try { fs.chmodSync(files.secret, 0o600); } catch { /* ignore */ }
  return secret;
}

function tokenOk(req, expectedSecret) {
  const raw = req.headers["x-grill-token"];
  if (typeof raw !== "string" || !raw || !expectedSecret) return false;
  const a = Buffer.from(raw, "utf8");
  const b = Buffer.from(expectedSecret, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function auditLog(files, { method, pathname, status, result, secretPresent }) {
  try {
    const entry = {
      at: new Date().toISOString(),
      method: String(method || ""),
      path: String(pathname || ""),
      status: Number(status || 0),
      result: String(result || ""),
      secretPresent: Boolean(secretPresent),
    };
    fs.appendFileSync(files.audit, JSON.stringify(entry) + "\n", { mode: 0o600 });
  } catch { /* best-effort audit log */ }
}

function readServerInfo(file) {
  if (!fs.existsSync(file)) return null;
  try {
    const info = readJson(file);
    return isObj(info) ? info : null;
  } catch {
    return null;
  }
}

function blankState({ topic, intent, doc }) {
  const now = new Date().toISOString();
  return {
    topic,
    intent: intent || "",
    doc: doc || "docs/design.md",
    created: now,
    agent: { status: "waiting", since: now, handled: 0 },
    note: "",
    terms: [],
    axes: [
      { key: "ux", name: "UX" },
      { key: "correct", name: "Correct" },
      { key: "risk", name: "Risk" },
      { key: "cost", name: "Cost" },
    ],
    questions: [],
  };
}

function isObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function clean(v) {
  if (Array.isArray(v)) return v.map(clean);
  if (!isObj(v)) return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (x !== null) out[k] = clean(x);
  return out;
}

function applyPatch(state, patch) {
  if (!isObj(patch)) throw new Error("patch must be an object");
  const out = { ...state };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "agent") {
      if (v === null) throw new Error("agent cannot be deleted");
      if (!isObj(v)) throw new Error("agent must be an object");
      const merged = { ...(isObj(out.agent) ? out.agent : { status: "waiting", handled: 0 }) };
      for (const [ak, av] of Object.entries(v)) {
        if (av === null) {
          if (ak === "handled") merged.handled = 0;
          else delete merged[ak];
        } else {
          merged[ak] = clean(av);
        }
      }
      if (merged.status && !merged.since) merged.since = new Date().toISOString();
      out.agent = merged;
      continue;
    }
    if (v === null) {
      delete out[k];
      continue;
    }
    if (k === "questions" && Array.isArray(v)) {
      out.questions = patchQuestions(out.questions || [], v);
      continue;
    }
    if (k === "terms" && Array.isArray(v)) {
      out.terms = patchTerms(out.terms || [], v);
      continue;
    }
    out[k] = clean(v);
  }
  validate(out);
  return out;
}

function patchQuestions(current, list) {
  const qs = current.slice();
  for (const p of list) {
    if (!isObj(p) || typeof p.id !== "string" || !p.id) throw new Error("every question needs a string id");
    const i = qs.findIndex((q) => q && q.id === p.id);
    if (i >= 0) {
      const prev = { ...qs[i] };
      for (const [k, v] of Object.entries(p)) {
        if (k === "id") continue;
        if (v === null) delete prev[k];
        else if (k === "thread") {
          if (!Array.isArray(v)) throw new Error(p.id + " thread must be an array");
          prev.thread = [...(prev.thread || []), ...v.map(clean)];
        } else prev[k] = clean(v);
      }
      qs[i] = prev;
      continue;
    }
    if (typeof p.title !== "string" || !p.title) throw new Error("a new question needs a title");
    if (p.round == null || !isObj(p.rec)) throw new Error("a new question needs round and rec");
    qs.push({
      status: "open",
      options: [],
      thread: [],
      ...clean(p),
    });
  }
  return qs;
}

function patchTerms(current, list) {
  const ts = current.slice();
  for (const t of list) {
    if (!isObj(t) || typeof t.term !== "string" || !t.term) throw new Error("every term needs a string term");
    const i = ts.findIndex((x) => x && x.term === t.term);
    if (i >= 0) ts[i] = clean(t);
    else ts.push(clean(t));
  }
  return ts;
}

const LEVELS = new Set(["skim", "check", "careful", "yours"]);
const RATINGS = new Set(["good", "mixed", "poor", "na"]);
const STATUSES = new Set(["open", "answered", "deferred", "reopened"]);
const PREVIEW_FORMATS = new Set(["openui"]);

function validate(s) {
  if (!isObj(s.agent)) throw new Error("agent must be an object");
  if (s.agent.handled != null && (!Number.isInteger(s.agent.handled) || s.agent.handled < 0)) {
    throw new Error("agent.handled must be a non-negative integer");
  }
  if (s.terms != null) {
    if (!Array.isArray(s.terms)) throw new Error("terms must be an array");
    for (const t of s.terms) {
      if (!isObj(t) || typeof t.term !== "string" || !t.term) throw new Error("every term needs a string term");
      if (t.avoid != null && (!Array.isArray(t.avoid) || !t.avoid.every((a) => typeof a === "string"))) {
        throw new Error("term " + t.term + " avoid must be an array of strings");
      }
    }
  }
  if (!Array.isArray(s.questions)) throw new Error("questions must be an array");
  const ids = new Set();
  for (const q of s.questions) {
    if (!q || typeof q.id !== "string") throw new Error("question missing id");
    if (ids.has(q.id)) throw new Error("duplicate question " + q.id);
    ids.add(q.id);
    if (!Number.isInteger(q.round) || q.round < 1) throw new Error(q.id + " round must be a positive integer");
    if (q.thread != null) {
      if (!Array.isArray(q.thread) || !q.thread.every((m) => isObj(m))) {
        throw new Error(q.id + " thread must be an array of objects");
      }
    }
    if (q.level != null && !LEVELS.has(q.level)) throw new Error(q.id + " has a bad level");
    if (q.status != null && !STATUSES.has(q.status)) throw new Error(q.id + " has a bad status");
    for (const o of q.options || []) {
      if (!o || typeof o.k !== "string") throw new Error(q.id + " option missing k");
      if (o.ratings) {
        for (const [axis, mark] of Object.entries(o.ratings)) {
          if (!RATINGS.has(mark)) throw new Error(q.id + " rating " + axis + " is bad");
        }
      }
    }
    if (q.preview != null) {
      if (!isObj(q.preview)) throw new Error(q.id + " preview must be an object");
      if (typeof q.preview.format !== "string" || !PREVIEW_FORMATS.has(q.preview.format)) {
        throw new Error(q.id + " preview has unsupported format");
      }
      if (!Array.isArray(q.preview.variants) || q.preview.variants.length === 0) {
        throw new Error(q.id + " preview.variants must be a non-empty array");
      }
      const variantKeys = new Set();
      for (const v of q.preview.variants) {
        if (!isObj(v)) throw new Error(q.id + " preview variant must be an object");
        if (typeof v.k !== "string" || !v.k) throw new Error(q.id + " preview variant missing k");
        if (variantKeys.has(v.k)) throw new Error(q.id + " duplicate preview variant " + v.k);
        variantKeys.add(v.k);
        if (typeof v.code !== "string" || !v.code.trim()) {
          throw new Error(q.id + " preview variant " + v.k + " missing code");
        }
        if (v.label != null && typeof v.label !== "string") {
          throw new Error(q.id + " preview variant " + v.k + " label must be a string");
        }
      }
      if (q.preview.defaultVariant != null) {
        if (typeof q.preview.defaultVariant !== "string" || !variantKeys.has(q.preview.defaultVariant)) {
          throw new Error(q.id + " preview.defaultVariant not found in variants");
        }
      }
    }
  }
}

function readPendingEvents(files) {
  const state = readJson(files.state);
  const handled = (state.agent && state.agent.handled) || 0;
  if (!fs.existsSync(files.events)) return [];
  const out = [];
  for (const line of fs.readFileSync(files.events, "utf8").split("\n")) {
    if (!line.trim()) continue;
    try {
      const ev = JSON.parse(line);
      if (ev.type === "send" && ev.seq > handled) out.push(ev);
    } catch {
      // Ignore partial or malformed lines while another writer appends.
    }
  }
  return out;
}

function lastSeq(file) {
  if (!fs.existsSync(file)) return 0;
  const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
  if (!lines.length) return 0;
  try {
    return JSON.parse(lines[lines.length - 1]).seq || lines.length;
  } catch {
    return lines.length;
  }
}

const hookQueue = [];
let hookRunning = false;

function parseHookArgv(raw) {
  const args = [];
  let cur = "";
  let quote = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < raw.length) cur += raw[++i];
      else cur += ch;
    } else if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) { args.push(cur); cur = ""; }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) args.push(cur);
  return args;
}

function drainHookQueue() {
  if (hookRunning || hookQueue.length === 0) return;
  const { hook, event } = hookQueue.shift();
  const argvList = parseHookArgv(String(hook || ""));
  if (argvList.length === 0) {
    drainHookQueue();
    return;
  }
  hookRunning = true;
  // Run with shell: false (no shell metacharacter interpretation) and isolate hook stdout onto stderr.
  const child = spawn(argvList[0], argvList.slice(1), {
    shell: false,
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, GRILL_SESSION: event.session },
  });
  child.stdout.on("data", (chunk) => {
    process.stderr.write(chunk);
  });
  child.stdin.on("error", () => { /* ignore EPIPE if hook exits early */ });
  child.stdin.end(JSON.stringify(event) + "\n");
  child.on("error", (err) => {
    process.stderr.write("GRILL_AGENT_CMD failed: " + err.message + "\n");
    hookRunning = false;
    drainHookQueue();
  });
  child.on("exit", (code, signal) => {
    if (code !== 0) {
      process.stderr.write("GRILL_AGENT_CMD exited " + (code ?? signal) + "\n");
    }
    hookRunning = false;
    drainHookQueue();
  });
}

function wakeAgent(event) {
  const hook = process.env.GRILL_AGENT_CMD;
  if (!hook) {
    process.stdout.write(JSON.stringify({
      type: "warning",
      message: "no agent configured: set GRILL_AGENT_CMD or run `node skills/grill-with-ui/server.mjs wait --session <dir>`",
    }) + "\n");
    return;
  }
  hookQueue.push({ hook, event });
  drainHookQueue();
}

function appendSend(files, actions) {
  const seq = lastSeq(files.events) + 1;
  const event = {
    type: "send",
    seq,
    at: new Date().toISOString(),
    session: files.root,
    actions,
  };
  fs.appendFileSync(files.events, JSON.stringify(event) + "\n");
  process.stdout.write(JSON.stringify(event) + "\n");
  wakeAgent(event);
  return event;
}

function hostOk(req) {
  const host = String(req.headers.host || "");
  return /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host);
}

function originOk(req, allowedOrigins) {
  const origin = req.headers.origin;
  if (typeof origin !== "string" || !origin) return false;
  return allowedOrigins.has(origin.toLowerCase());
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    let tooLarge = false;
    req.on("data", (c) => {
      if (tooLarge) return;
      n += c.length;
      if (n > limit) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (tooLarge) reject(Object.assign(new Error("body too large"), { status: 413 }));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

const PAGE_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";

function send(res, status, body, type, extra) {
  const headers = {
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...(extra || {}),
  };
  res.writeHead(status, headers);
  res.end(body);
}

function json(res, status, value) {
  send(res, status, JSON.stringify(value), "application/json");
}

function serve(dir) {
  const files = sessionFiles(dir);
  if (!fs.existsSync(files.state)) die("no session at " + files.root);
  const existing = readServerInfo(files.server);
  if (existing && pidAlive(existing.pid)) {
    die("server already running for " + files.root + " at " + existing.url + " (pid " + existing.pid + ")");
  }
  const portFlag = flag("port");
  let port = 0;
  if (portFlag !== null) {
    if (!/^\d+$/.test(portFlag)) die("--port must be an integer between 0 and 65535");
    port = Number(portFlag);
    if (!Number.isInteger(port) || port < 0 || port > 65535) die("--port must be an integer between 0 and 65535");
  }

  const sessionSecret = ensureSessionSecret(files);
  let allowedOrigins = new Set();

  const server = http.createServer(async (req, res) => {
    const rawPath = String(req.url || "/").split("?")[0];
    const secretPresent = typeof req.headers["x-grill-token"] === "string" && req.headers["x-grill-token"].length > 0;
    try {
      if (!hostOk(req)) {
        auditLog(files, { method: req.method, pathname: rawPath, status: 403, result: "reject_host", secretPresent });
        return json(res, 403, { error: "loopback only" });
      }
      if (req.method === "GET" && rawPath.startsWith("/assets/")) {
        const filename = rawPath.slice("/assets/".length);
        if (
          !filename ||
          filename === "." ||
          filename === ".." ||
          filename.includes("/") ||
          filename.includes("\\") ||
          filename.includes("%") ||
          !/^[a-zA-Z0-9._-]+$/.test(filename)
        ) {
          return json(res, 400, { error: "invalid asset path" });
        }
        if (!filename.endsWith(".js")) {
          return json(res, 404, { error: "not found" });
        }
        const full = path.join(ASSETS_DIR, filename);
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
          return json(res, 404, { error: "not found" });
        }
        return send(res, 200, fs.readFileSync(full), "application/javascript; charset=utf-8");
      }
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/page.html")) {
        return send(res, 200, fs.readFileSync(PAGE), "text/html; charset=utf-8", {
          "content-security-policy": PAGE_CSP,
        });
      }
      if (req.method === "GET" && url.pathname === "/state") {
        if (!tokenOk(req, sessionSecret)) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 401, result: "reject_auth", secretPresent });
          return json(res, 401, { error: "unauthorized" });
        }
        const state = readJson(files.state);
        const pending = readPendingEvents(files);
        auditLog(files, { method: req.method, pathname: url.pathname, status: 200, result: "accept", secretPresent });
        return json(res, 200, { ...state, pendingSeqs: pending.map((e) => e.seq) });
      }
      if (req.method === "GET" && url.pathname === "/events") {
        if (!tokenOk(req, sessionSecret)) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 401, result: "reject_auth", secretPresent });
          return json(res, 401, { error: "unauthorized" });
        }
        const body = fs.existsSync(files.events) ? fs.readFileSync(files.events) : "";
        auditLog(files, { method: req.method, pathname: url.pathname, status: 200, result: "accept", secretPresent });
        return send(res, 200, body, "application/x-ndjson");
      }
      if (req.method === "POST" && url.pathname === "/send") {
        if (!originOk(req, allowedOrigins)) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 403, result: "reject_origin", secretPresent });
          return json(res, 403, { error: "cross-origin POST blocked" });
        }
        if (!tokenOk(req, sessionSecret)) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 401, result: "reject_auth", secretPresent });
          return json(res, 401, { error: "unauthorized" });
        }
        const ct = String(req.headers["content-type"] || "").toLowerCase();
        if (!ct.startsWith("application/json")) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 415, result: "reject_content_type", secretPresent });
          return json(res, 415, { error: "content-type must be application/json" });
        }
        const raw = await readBody(req);
        let body;
        try {
          body = JSON.parse(raw || "{}");
        } catch {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 400, result: "reject_json", secretPresent });
          return json(res, 400, { error: "Invalid JSON" });
        }
        if (!isObj(body) || !Array.isArray(body.actions) || body.actions.length === 0) {
          auditLog(files, { method: req.method, pathname: url.pathname, status: 400, result: "reject_body", secretPresent });
          return json(res, 400, { error: "body must be a JSON object with a non-empty actions array" });
        }
        for (const a of body.actions) {
          if (!isObj(a) || typeof a.type !== "string") {
            auditLog(files, { method: req.method, pathname: url.pathname, status: 400, result: "reject_action", secretPresent });
            return json(res, 400, { error: "each action needs a type" });
          }
        }
        const event = appendSend(files, body.actions);
        auditLog(files, { method: req.method, pathname: url.pathname, status: 200, result: "accept", secretPresent });
        return json(res, 200, { ok: true, seq: event.seq });
      }
      json(res, 404, { error: "not found" });
    } catch (err) {
      const status = err && err.status === 413 ? 413 : 500;
      const msg = status === 413 ? "body too large" : "server error";
      auditLog(files, { method: req.method, pathname: rawPath, status, result: "error", secretPresent });
      json(res, status, { error: msg });
    }
  });

  function cleanup() {
    try {
      const info = readServerInfo(files.server);
      if (info && info.pid === process.pid) fs.unlinkSync(files.server);
    } catch { /* best effort */ }
  }

  server.on("error", (err) => {
    cleanup();
    die("server error: " + err.message);
  });

  process.on("SIGINT", () => { cleanup(); process.exit(0); });
  process.on("SIGTERM", () => { cleanup(); process.exit(0); });

  server.listen(port, "127.0.0.1", () => {
    const addr = server.address();
    const live = typeof addr === "object" && addr ? addr.port : port;
    allowedOrigins = new Set([
      "http://127.0.0.1:" + live,
      "http://localhost:" + live,
      "http://[::1]:" + live,
    ]);
    const url = "http://127.0.0.1:" + live + "/";
    writeJsonAtomic(files.server, { url, port: live, pid: process.pid });
    process.stdout.write(JSON.stringify({ type: "ready", url, session: files.root, pid: process.pid }) + "\n");
  });
}

function cmdNew() {
  const topic = flag("topic");
  if (!topic) die("new needs --topic");
  const home = resolveHome(true);
  const id = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "") + "-" + crypto.randomBytes(2).toString("hex");
  const dir = path.join(home, "sessions", id);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const files = sessionFiles(dir);
  writeJsonAtomic(files.state, blankState({ topic, intent: flag("intent") || "", doc: flag("doc") || "docs/design.md" }));
  fs.writeFileSync(files.events, "");
  ensureSessionSecret(files);
  process.stdout.write(JSON.stringify({ session: files.root, id, topic }) + "\n");
}

function cmdStop() {
  const dir = flag("session");
  if (!dir) die("stop needs --session");
  const files = sessionFiles(dir);
  const info = readServerInfo(files.server);
  if (!info || !pidAlive(info.pid)) {
    try { if (fs.existsSync(files.server)) fs.unlinkSync(files.server); } catch { /* ignore */ }
    process.stdout.write(JSON.stringify({ ok: true, stopped: false, session: files.root }) + "\n");
    return;
  }
  try {
    process.kill(info.pid, "SIGTERM");
  } catch (err) {
    die("could not stop pid " + info.pid + ": " + err.message);
  }
  const waitDeadline = Date.now() + 2000;
  while (Date.now() < waitDeadline && pidAlive(info.pid)) {
    const sab = new SharedArrayBuffer(4);
    Atomics.wait(new Int32Array(sab), 0, 0, 25);
  }
  if (!pidAlive(info.pid)) {
    try { if (fs.existsSync(files.server)) fs.unlinkSync(files.server); } catch { /* ignore */ }
  }
  process.stdout.write(JSON.stringify({ ok: true, stopped: true, pid: info.pid, session: files.root }) + "\n");
}

function cmdPatch() {
  const dir = flag("session");
  if (!dir) die("patch needs --session");
  const files = sessionFiles(dir);
  if (!fs.existsSync(files.state)) die("no session at " + files.root);
  const raw = fs.readFileSync(0, "utf8");
  let patch;
  try {
    patch = JSON.parse(raw);
  } catch {
    die("patch stdin is not JSON");
  }
  try {
    const summary = withStateLock(files.lock, () => {
      const next = applyPatch(readJson(files.state), patch);
      if (next.agent && next.agent.status && patch.agent && patch.agent.status && !patch.agent.since) {
        next.agent.since = new Date().toISOString();
      }
      writeJsonAtomic(files.state, next);
      const open = next.questions.filter((q) => q.status === "open" || q.status === "reopened").length;
      return {
        ok: true,
        questions: next.questions.length,
        open,
        handled: next.agent && next.agent.handled || 0,
      };
    });
    process.stdout.write(JSON.stringify(summary) + "\n");
  } catch (err) {
    die(err.message, 2);
  }
}

function cmdPending() {
  const dir = flag("session");
  if (!dir) die("pending needs --session");
  const files = sessionFiles(dir);
  if (!fs.existsSync(files.state)) die("no session at " + files.root);
  for (const ev of readPendingEvents(files)) {
    process.stdout.write(JSON.stringify(ev) + "\n");
  }
}

function cmdWait() {
  const dir = flag("session");
  if (!dir) die("wait needs --session");
  const files = sessionFiles(dir);
  if (!fs.existsSync(files.state)) die("no session at " + files.root);

  const timeoutRaw = flag("timeout") || process.env.GRILL_WAIT_TIMEOUT || "600";
  const timeoutSec = Number(timeoutRaw);
  if (!Number.isFinite(timeoutSec) || timeoutSec <= 0) die("--timeout must be a positive number of seconds");

  const immediate = readPendingEvents(files);
  if (immediate.length > 0) {
    for (const ev of immediate) process.stdout.write(JSON.stringify(ev) + "\n");
    process.exit(0);
  }

  const startedAt = Date.now();
  const deadline = startedAt + timeoutSec * 1000;
  const startupGraceMs = Math.min(3000, Math.floor(timeoutSec * 1000));
  const pollMs = 200;
  let sawLiveServer = false;

  function check() {
    try {
      const pending = readPendingEvents(files);
      if (pending.length > 0) {
        for (const ev of pending) process.stdout.write(JSON.stringify(ev) + "\n");
        process.exit(0);
      }
    } catch {
      // Retry on transient read/rename overlap.
    }
    const srv = readServerInfo(files.server);
    const alive = Boolean(srv && pidAlive(srv.pid));
    if (alive) {
      sawLiveServer = true;
    } else if (sawLiveServer || Date.now() - startedAt >= startupGraceMs) {
      process.stdout.write(JSON.stringify({
        type: "server_gone",
        session: files.root,
        message: "Card UI server is not running; start `node skills/grill-with-ui/server.mjs serve --session <dir>` before waiting",
      }) + "\n");
      process.exit(2);
    }
    if (Date.now() >= deadline) {
      process.stdout.write(JSON.stringify({
        type: "timeout",
        session: files.root,
        seconds: timeoutSec,
        message: "timed out waiting for user Send; do not assume approval or pick the recommended option",
      }) + "\n");
      process.exit(124);
    }
    setTimeout(check, pollMs);
  }

  setTimeout(check, pollMs);
}

function cmdList() {
  const seen = new Set();
  const entries = [];
  for (const root of sessionRootsForList()) {
    let dirs;
    try {
      if (!fs.existsSync(root)) continue;
      dirs = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const files = sessionFiles(path.join(root, d.name));
      if (seen.has(files.root) || !fs.existsSync(files.state)) continue;
      seen.add(files.root);
      try {
        const state = readJson(files.state);
        const pending = readPendingEvents(files).length;
        const open = (state.questions || []).filter((q) => q.status === "open" || q.status === "reopened").length;
        const srv = readServerInfo(files.server);
        const liveUrl = srv && pidAlive(srv.pid) ? srv.url : null;
        entries.push({
          id: d.name,
          session: files.root,
          topic: state.topic || "",
          created: state.created || "",
          open,
          pending,
          liveUrl,
        });
      } catch { /* skip unreadable session */ }
    }
  }
  entries.sort((a, b) => (b.created || "").localeCompare(a.created || ""));
  process.stdout.write(JSON.stringify(entries, null, 2) + "\n");
}

function cmdUrl() {
  const dir = flag("session");
  if (!dir) die("url needs --session");
  const files = sessionFiles(dir);
  const info = readServerInfo(files.server);
  if (!info) die("server is not running for " + files.root);
  if (!pidAlive(info.pid)) {
    die("server for " + files.root + " is not running (stale pid " + info.pid + ")");
  }
  process.stdout.write(info.url + "\n");
}

function formatClipboardFailure(res) {
  if (res.error) {
    if (res.error.code === "ETIMEDOUT") return "timed out";
    return "spawn error: " + (res.error.code || "unknown");
  }
  if (res.signal) return "killed by signal " + res.signal;
  return "exit status " + String(res.status);
}

function copySecretToClipboard(secret) {
  const opts = {
    shell: false,
    input: secret,
    stdio: ["pipe", "ignore", "ignore"],
    timeout: 5000,
  };

  if (Object.hasOwn(process.env, "GRILL_CLIPBOARD_CMD")) {
    const custom = process.env.GRILL_CLIPBOARD_CMD;
    if (typeof custom !== "string" || custom.length === 0 || /\s/.test(custom)) {
      return { ok: false, reason: "invalid GRILL_CLIPBOARD_CMD" };
    }
    const res = spawnSync(custom, [], opts);
    if (!res.error && res.status === 0) return { ok: true };
    return { ok: false, reason: formatClipboardFailure(res) };
  }

  let candidates;
  if (process.platform === "darwin") {
    candidates = [["pbcopy", []]];
  } else if (process.platform === "win32") {
    candidates = [["clip", []]];
  } else {
    candidates = [];
    const hasWayland = Boolean(process.env.WAYLAND_DISPLAY && process.env.WAYLAND_DISPLAY.trim());
    if (hasWayland) candidates.push(["wl-copy", []]);
    candidates.push(["xclip", ["-selection", "clipboard"]]);
    candidates.push(["xsel", ["--clipboard", "--input"]]);
    if (!hasWayland) candidates.push(["wl-copy", []]);
  }

  let firstNonEnoentReason = null;
  for (const [bin, args] of candidates) {
    const res = spawnSync(bin, args, opts);
    if (!res.error && res.status === 0) return { ok: true };
    if (!(res.error && res.error.code === "ENOENT") && firstNonEnoentReason === null) {
      firstNonEnoentReason = formatClipboardFailure(res);
    }
  }
  return { ok: false, reason: firstNonEnoentReason || "no clipboard tool found" };
}

function cmdToken() {
  const dir = flag("session");
  if (!dir) die("token needs --session");
  const files = sessionFiles(dir);
  if (!fs.existsSync(files.state)) die("no session at " + files.root);
  const secret = ensureSessionSecret(files);
  if (!hasFlag("copy")) {
    process.stdout.write(secret + "\n");
    return;
  }
  const result = copySecretToClipboard(secret);
  if (result.ok) {
    process.stdout.write("Session key copied to your clipboard — paste it into the Card UI in your browser.\n");
    return;
  }
  die(
    "Could not copy session key to clipboard (" + result.reason + "). Run without --copy to print it:\n" +
    "  node skills/grill-with-ui/server.mjs token --session " + dir,
    1
  );
}

if (cmd === "new") cmdNew();
else if (cmd === "serve") {
  const dir = flag("session");
  if (!dir) die("serve needs --session");
  serve(dir);
} else if (cmd === "stop") cmdStop();
else if (cmd === "patch") cmdPatch();
else if (cmd === "pending") cmdPending();
else if (cmd === "wait") cmdWait();
else if (cmd === "list") cmdList();
else if (cmd === "url") cmdUrl();
else if (cmd === "token") cmdToken();
else {
  die(`Usage:
  node skills/grill-with-ui/server.mjs new --topic T [--intent I] [--doc P]
  node skills/grill-with-ui/server.mjs serve --session DIR [--port N]
  node skills/grill-with-ui/server.mjs stop --session DIR
  node skills/grill-with-ui/server.mjs patch --session DIR < patch.json
  node skills/grill-with-ui/server.mjs wait --session DIR [--timeout SEC]
  node skills/grill-with-ui/server.mjs pending --session DIR
  node skills/grill-with-ui/server.mjs list
  node skills/grill-with-ui/server.mjs url --session DIR
  node skills/grill-with-ui/server.mjs token --session DIR [--copy]`);
}
