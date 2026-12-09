#!/bin/sh
# List Craft apps, export one asset, and place it in a Figcraft window.
# Figcraft is started only for the place/demo step and is stopped afterward.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
assets=$root/craft-assets
port=7979
bin=${HOME}/.local/bin

mkdir -p "$assets"

have() {
  command -v "$1" >/dev/null 2>&1 || [ -x "$bin/$1" ]
}

# Prints: name <tab> mode <tab> launch <tab> endpoint
# mode is mcp, cli-only, window, or gui-only. AntiCraft is not a binary and is skipped.
discover_apps() {
  names=$(
    {
      find "$bin" /usr/bin -maxdepth 1 \( -name '*craft' -o -name '*craft-cli' -o -name 'anicraft' \) -printf '%f\n' 2>/dev/null
    } | sed 's/-cli$//' | sort -u
  )
  printf '%s\n' "$names" | while read -r name; do
    [ -n "${name:-}" ] || continue
    case "$name" in
      anticraft|*minecraft*) continue ;;
    esac
    gui=-
    cli=-
    if have "$name"; then gui=$(path_of "$name"); fi
    if have "${name}-cli"; then cli=$(path_of "${name}-cli"); fi
    if [ "$name" = figcraft ]; then
      printf '%s\twindow\t%s --control %s\t%s mcp --attach %s\n' \
        "$name" "$gui" "$port" "$cli" "$port"
      continue
    fi
    if [ "$cli" != - ] && timeout 3 "$cli" mcp --help >/dev/null 2>&1; then
      printf '%s\tmcp\t%s\t%s mcp\n' "$name" "$gui" "$cli"
      continue
    fi
    if [ "$cli" != - ]; then
      printf '%s\tcli-only\t%s\tmanual place into Figcraft\n' "$name" "$cli"
      continue
    fi
    if [ "$gui" != - ]; then
      printf '%s\tgui-only\t%s\tnone\n' "$name" "$gui"
    fi
  done
  if have artcraft-launcher; then
    printf '%s\tgui-only\t%s\tnone\n' artcraft-launcher "$(path_of artcraft-launcher)"
  fi
}

path_of() {
  if command -v "$1" >/dev/null 2>&1; then
    command -v "$1"
  else
    printf '%s\n' "$bin/$1"
  fi
}

list_apps() {
  discover_apps | while IFS=$(printf '\t') read -r name mode launch endpoint; do
    printf '%s mode=%s launch=%s endpoint=%s\n' "$name" "$mode" "$launch" "$endpoint"
  done
}

export_pdfcraft() {
  out=$assets/desk-mark.pdf
  png=$assets/desk-mark.png
  cat > "$out" << 'EOF'
%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 68>>stream
BT /F1 24 Tf 36 100 Td (Valdorian Desk) Tj ET
endstream
endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
EOF
  pdfcraft-cli render "$out" --page 1 --dpi 72 --out "$png"
  printf '%s\n' "$png"
}

export_vectorcraft() {
  png=$assets/vector-mark.png
  vectorcraft-cli run \
    --cmd file.new --params '{"name":"Desk vector","width":200,"height":200,"units":"Pixels"}' \
    --export "$png" >/tmp/craft-bridge-vector.log
  printf '%s\n' "$png"
}

stop_figcraft() {
  if [ -f "$assets/figcraft.pid" ]; then
    pid=$(cat "$assets/figcraft.pid")
    kill "$pid" 2>/dev/null || true
    rm -f "$assets/figcraft.pid"
  fi
  pkill -f 'figcraft --control 7979' 2>/dev/null || true
}

start_figcraft() {
  if ss -ltn | awk -v p=":$port" '$4 ~ p { found=1 } END { exit !found }'; then
    return 0
  fi
  figcraft --control "$port" >/tmp/craft-bridge-figcraft.log 2>&1 &
  echo $! > "$assets/figcraft.pid"
  i=0
  while [ "$i" -lt 50 ]; do
    if ss -ltn | awk -v p=":$port" '$4 ~ p { found=1 } END { exit !found }'; then
      return 0
    fi
    i=$((i + 1))
    sleep 0.1
  done
  echo "figcraft did not open port $port" >&2
  return 1
}

place_in_figcraft() {
  image=$1
  start_figcraft
  python3 - "$image" "$port" << 'PY'
import json, select, subprocess, sys

image, port = sys.argv[1], sys.argv[2]
proc = subprocess.Popen(
    ["figcraft-cli", "mcp", "--attach", port],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    stderr=subprocess.DEVNULL,
)
next_id = 1

def send(msg):
    proc.stdin.write((json.dumps(msg) + "\n").encode())
    proc.stdin.flush()

def read(timeout=20):
    ready, _, _ = select.select([proc.stdout], [], [], timeout)
    if not ready:
        raise TimeoutError("figcraft mcp did not answer")
    line = proc.stdout.readline()
    if not line:
        raise EOFError("figcraft mcp closed")
    return json.loads(line)

def request(method, params=None):
    global next_id
    msg = {"jsonrpc": "2.0", "id": next_id, "method": method}
    next_id += 1
    if params is not None:
        msg["params"] = params
    send(msg)
    return read()

init = request("initialize", {
    "protocolVersion": "2024-11-05",
    "capabilities": {},
    "clientInfo": {"name": "craft-bridge", "version": "0.1"},
})
send({"jsonrpc": "2.0", "method": "notifications/initialized"})
tools = request("tools/list")
names = [tool.get("name") for tool in tools.get("result", {}).get("tools", [])]
print("tools", ",".join(names))
runner = "run_command" if "run_command" in names else (names[0] if names else "")
if not runner:
    print("init", json.dumps(init)[:400])
    sys.exit(1)

def call(command, params):
    return request("tools/call", {
        "name": runner,
        "arguments": {"command": command, "params": params},
    })

new = call("file.new", {"name": "Desk mark"})
placed = call("file.placeImage", {"path": image, "x": 40, "y": 40, "name": "desk-mark"})
print("placed", json.dumps(placed)[:500])
text = json.dumps(placed)
if placed.get("error") or new.get("error") or '"isError": true' in text or "No such file" in text:
    sys.exit(1)
proc.terminate()
PY
}

trap stop_figcraft EXIT
cmd=${1:-list}
case "$cmd" in
  list) list_apps ;;
  export) export_pdfcraft ;;
  place) place_in_figcraft "$2" ;;
  demo)
    png=$(export_pdfcraft)
    place_in_figcraft "$png"
    stop_figcraft
    printf 'asset %s\n' "$png"
    ;;
  demo-vector)
    png=$(export_vectorcraft)
    place_in_figcraft "$png"
    stop_figcraft
    printf 'asset %s\n' "$png"
    ;;
  *)
    echo "use: list | export | place <png> | demo | demo-vector" >&2
    exit 2
    ;;
esac
