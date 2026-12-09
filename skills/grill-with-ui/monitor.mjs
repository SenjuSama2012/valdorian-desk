#!/usr/bin/env node
// Runs one grill server and watches its stdout.
// A line {"type":"send",...} is the user pressing Send.
// That line is copied to <session>/wake.jsonl and printed here.
// The agent command runs inside server.mjs when GRILL_AGENT_CMD is set.
//
//   node skills/grill-with-ui/monitor.mjs --session DIR [--port N]
//   GRILL_AGENT_CMD='your-agent-hook' node skills/grill-with-ui/monitor.mjs --session DIR

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
process.stdout.on("error", (err) => {
  if (!err || err.code !== "EPIPE") throw err;
});
const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf("--" + name);
  if (i === -1 || i + 1 >= argv.length) return null;
  return argv[i + 1];
}

const session = flag("session");
if (!session) {
  process.stderr.write("monitor needs --session DIR\n");
  process.exit(1);
}

const serverArgs = [path.join(HERE, "server.mjs"), "serve", "--session", path.resolve(session)];
const port = flag("port");
if (port) serverArgs.push("--port", port);

const child = spawn(process.execPath, serverArgs, { stdio: ["ignore", "pipe", "inherit"] });
const wakeFile = path.join(path.resolve(session), "wake.jsonl");
let buf = "";

function wake(line) {
  let event;
  try {
    event = JSON.parse(line);
  } catch {
    return;
  }
  if (event.type === "ready") {
    process.stdout.write(line + "\n");
    return;
  }
  if (event.type !== "send" && event.type !== "warning") return;
  if (event.type === "send") fs.appendFileSync(wakeFile, line + "\n");
  process.stdout.write(line + "\n");
}

child.stdout.on("data", (chunk) => {
  buf += chunk.toString("utf8");
  let nl;
  while ((nl = buf.indexOf("\n")) !== -1) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (line) wake(line);
  }
});

child.on("exit", (code) => process.exit(code == null ? 1 : code));
process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
