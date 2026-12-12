#!/usr/bin/env node
// Hardened single-file loopback preview server for improve-codebase-architecture HTML reports.
//
//   node skills/improve-codebase-architecture/preview.mjs --file <path.html> [--port 0] [--timeout 1800]

import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MiB
const MAX_TIMEOUT_SEC = 2147483; // 32-bit setTimeout safety cap
const CHUNK_SIZE = 64 * 1024;

function die(msg) {
  process.stderr.write(msg.replace(/\n?$/, "\n"));
  process.exit(1);
}

const argv = process.argv.slice(2);

function flag(name) {
  const key = "--" + name;
  const idx = argv.indexOf(key);
  if (idx === -1) return null;
  if (idx + 1 >= argv.length) die(key + " requires a value");
  const val = argv[idx + 1];
  if (val.startsWith("--")) die(key + " requires a value (got " + val + ")");
  return val;
}

const rawFile = flag("file");
if (!rawFile) die("--file is required");
if (!rawFile.toLowerCase().endsWith(".html")) {
  die("--file must point to a .html file");
}

const rawPort = flag("port");
let port = 0;
if (rawPort !== null) {
  if (!/^\d+$/.test(rawPort)) die("--port must be an integer between 0 and 65535");
  port = Number(rawPort);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    die("--port must be an integer between 0 and 65535");
  }
}

const rawTimeout = flag("timeout");
let timeoutSec = 1800;
if (rawTimeout !== null) {
  if (rawTimeout.trim() === "") {
    die("--timeout must be a finite number between 0 and " + MAX_TIMEOUT_SEC);
  }
  timeoutSec = Number(rawTimeout);
  if (!Number.isFinite(timeoutSec) || timeoutSec < 0 || timeoutSec > MAX_TIMEOUT_SEC) {
    die("--timeout must be a finite number between 0 and " + MAX_TIMEOUT_SEC);
  }
}

const resolvedPath = path.resolve(rawFile);

let lst;
try {
  lst = fs.lstatSync(resolvedPath);
} catch (err) {
  die("cannot inspect --file: " + (err && err.message ? err.message : String(err)));
}
if (lst.isSymbolicLink() || !lst.isFile()) {
  die("refusing non-regular or symlinked --file: " + resolvedPath);
}

const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
let fd;
try {
  fd = fs.openSync(resolvedPath, openFlags);
} catch (err) {
  die("cannot open --file safely: " + (err && err.message ? err.message : String(err)));
}

let htmlBuffer;
try {
  const st = fs.fstatSync(fd);
  if (!st.isFile()) {
    die("refusing non-regular --file after open: " + resolvedPath);
  }
  if (st.size > MAX_BYTES) {
    die("--file exceeds maximum allowed size of " + MAX_BYTES + " bytes");
  }

  const chunks = [];
  let total = 0;
  const scratch = Buffer.allocUnsafe(CHUNK_SIZE);
  while (true) {
    const remaining = MAX_BYTES - total;
    const toRead = Math.min(CHUNK_SIZE, remaining + 1);
    const n = fs.readSync(fd, scratch, 0, toRead, null);
    if (n === 0) break;
    total += n;
    if (total > MAX_BYTES) {
      die("--file exceeded maximum allowed size of " + MAX_BYTES + " bytes while reading");
    }
    chunks.push(Buffer.from(scratch.subarray(0, n)));
  }
  htmlBuffer = Buffer.concat(chunks, total);
} finally {
  try {
    fs.closeSync(fd);
  } catch { /* ignore close errors */ }
}

let allowedHosts = new Set();

const server = http.createServer((req, res) => {
  const host = String(req.headers.host || "").toLowerCase();
  if (!allowedHosts.has(host)) {
    const body = JSON.stringify({ error: "forbidden host" });
    res.writeHead(403, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end(body);
    return;
  }

  if (req.method !== "GET") {
    res.writeHead(405, {
      allow: "GET",
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end("Method Not Allowed\n");
    return;
  }

  let pathname = "/";
  try {
    pathname = new URL(req.url || "/", "http://127.0.0.1").pathname;
  } catch {
    res.writeHead(400, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end("Bad Request\n");
    return;
  }

  if (pathname !== "/" && pathname !== "/index.html") {
    res.writeHead(404, {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end("Not Found\n");
    return;
  }

  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "content-length": String(htmlBuffer.length),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "content-security-policy": "frame-ancestors 'none'",
  });
  res.end(htmlBuffer);
});

let shutdownTimer = null;
let closing = false;

function shutdown() {
  if (closing) return;
  closing = true;
  if (shutdownTimer !== null) {
    clearTimeout(shutdownTimer);
    shutdownTimer = null;
  }
  if (typeof server.closeAllConnections === "function") {
    server.closeAllConnections();
  }
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.on("error", (err) => {
  die("preview server error: " + (err && err.message ? err.message : String(err)));
});

server.listen(port, "127.0.0.1", () => {
  const addr = server.address();
  const boundPort = typeof addr === "object" && addr ? addr.port : port;
  allowedHosts = new Set([
    "127.0.0.1:" + boundPort,
    "localhost:" + boundPort,
    "[::1]:" + boundPort,
  ]);
  const url = "http://127.0.0.1:" + boundPort + "/";
  process.stdout.write(
    JSON.stringify({ type: "ready", url, file: resolvedPath, pid: process.pid }) + "\n"
  );
  if (timeoutSec > 0) {
    shutdownTimer = setTimeout(shutdown, Math.round(timeoutSec * 1000));
  }
});
