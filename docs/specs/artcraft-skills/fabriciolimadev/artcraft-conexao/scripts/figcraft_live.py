"""Read a live FigCraft session through the MCP entry already configured in Codex."""

import argparse
import base64
import json
from pathlib import Path
import re
import subprocess
import sys
import tomllib


TOOLS = ("inspect_ui", "inspect_document", "get_node", "screenshot")


def configured_command():
    config_path = Path.home() / ".codex" / "config.toml"
    config = tomllib.loads(config_path.read_text(encoding="utf-8"))
    server = config.get("mcp_servers", {}).get("figcraft", {})
    command = Path(server.get("command", ""))
    args = server.get("args", [])
    if (
        server.get("enabled") is False
        or command.name.lower() != "figcraft-cli.exe"
        or not command.is_absolute()
        or not command.is_file()
        or len(args) != 3
        or args[:2] != ["mcp", "--attach"]
        or not re.fullmatch(r"(?:127\.0\.0\.1:)?[0-9]{1,5}", args[2])
        or not 1 <= int(args[2].rsplit(":", 1)[-1]) <= 65535
    ):
        raise ValueError("A entrada figcraft do Codex precisa configurar o CLI local com mcp --attach PORT.")
    return [str(command), *args]


def call_tool(tool, arguments):
    messages = [
        {
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "artcraft-skills", "version": "1.0.0"},
            },
        },
        {"method": "notifications/initialized"},
        {"id": 2, "method": "tools/call", "params": {"name": tool, "arguments": arguments}},
    ]
    request = "".join(json.dumps({"jsonrpc": "2.0", **msg}) + "\n" for msg in messages)
    process = subprocess.run(
        configured_command(),
        input=request.encode("utf-8"),
        capture_output=True,
        timeout=75,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if process.returncode:
        raise RuntimeError(f"O CLI do FigCraft terminou com código {process.returncode}.")
    replies = {}
    for line in process.stdout.splitlines():
        message = json.loads(line)
        if "id" in message:
            replies[message["id"]] = message
    for request_id in (1, 2):
        if request_id not in replies:
            raise RuntimeError(f"O MCP encerrou antes de responder à solicitação {request_id}.")
        if "error" in replies[request_id]:
            raise RuntimeError(replies[request_id]["error"].get("message", "Erro MCP."))
    return replies[2]["result"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tool", choices=TOOLS)
    parser.add_argument("--params", default="{}", help="Argumentos da ferramenta como objeto JSON.")
    parser.add_argument("--output", type=Path, help="Caminho de um novo PNG para a ferramenta screenshot.")
    options = parser.parse_args()
    if options.output and (options.tool != "screenshot" or options.output.suffix.lower() != ".png"):
        parser.error("--output só se aplica a screenshot e deve terminar em .png.")
    try:
        params = json.loads(options.params)
        if not isinstance(params, dict):
            raise ValueError("--params precisa ser um objeto JSON.")
        response = call_tool(options.tool, params)
        blocks = response.get("content", [])
        if response.get("isError"):
            detail = next((block["text"] for block in blocks if block.get("type") == "text"), "Erro da ferramenta.")
            raise RuntimeError(detail)
        texts = [block["text"] for block in blocks if block.get("type") == "text"]
        if options.output:
            png = next(
                (block["data"] for block in blocks if block.get("type") == "image" and block.get("mimeType") == "image/png"),
                None,
            )
            if png is None:
                raise RuntimeError("O FigCraft não devolveu um PNG.")
            with options.output.open("xb") as output:
                output.write(base64.b64decode(png, validate=True))
        for item in texts:
            print(item)
        if options.output:
            print(f"PNG: {options.output.resolve()}")
    except (OSError, ValueError, RuntimeError, KeyError, subprocess.TimeoutExpired) as error:
        parser.exit(1, f"FigCraft: {error}\n")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
