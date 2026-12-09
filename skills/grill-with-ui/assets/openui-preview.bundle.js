/* Grill with Senju — Zero-Dependency OpenUI Preview Renderer (Browser IIFE + Node vm-testable) */
(function (rootGlobal) {
  "use strict";

  var UNSAFE_URL_RE = /^\s*(javascript|data|vbscript)\s*:/i;

  function sanitizeUrl(val) {
    if (typeof val !== "string") return "";
    if (UNSAFE_URL_RE.test(val)) return "";
    return val;
  }

  // ---------------- Tokenizer ----------------
  function tokenize(src) {
    var tokens = [];
    var i = 0;
    var n = src.length;
    var line = 1;
    while (i < n) {
      var ch = src[i];
      if (ch === " " || ch === "\t" || ch === "\r") { i++; continue; }
      if (ch === "\n") { tokens.push({ type: "nl", value: "\n", line: line }); line++; i++; continue; }
      if (ch === "/" && src[i + 1] === "/") {
        while (i < n && src[i] !== "\n") i++;
        continue;
      }
      if ("()[]{},:=;".indexOf(ch) !== -1) {
        tokens.push({ type: ch, value: ch, line: line });
        i++;
        continue;
      }
      if (ch === '"' || ch === "'") {
        var quote = ch;
        var startLine = line;
        i++;
        var out = "";
        var closed = false;
        while (i < n) {
          var c = src[i++];
          if (c === quote) { closed = true; break; }
          if (c === "\\") {
            if (i >= n) break;
            var esc = src[i++];
            if (esc === "n") out += "\n";
            else if (esc === "t") out += "\t";
            else if (esc === "r") out += "\r";
            else out += esc;
          } else {
            if (c === "\n") line++;
            out += c;
          }
        }
        tokens.push({ type: "str", value: out, unclosed: !closed, line: startLine });
        continue;
      }
      if (ch === "$") {
        var vStart = i++;
        while (i < n && /[A-Za-z0-9_.-]/.test(src[i])) i++;
        tokens.push({ type: "var", value: src.slice(vStart + 1, i) || "var", line: line });
        continue;
      }
      if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(src[i + 1] || ""))) {
        var nStart = i;
        if (ch === "-") i++;
        while (i < n && /[0-9.]/.test(src[i])) i++;
        tokens.push({ type: "num", value: Number(src.slice(nStart, i)), line: line });
        continue;
      }
      if (/[A-Za-z_]/.test(ch)) {
        var idStart = i;
        while (i < n && /[A-Za-z0-9_-]/.test(src[i])) i++;
        var word = src.slice(idStart, i);
        if (word === "true" || word === "false") {
          tokens.push({ type: "bool", value: word === "true", line: line });
        } else if (word === "null") {
          tokens.push({ type: "null", value: null, line: line });
        } else {
          tokens.push({ type: "id", value: word, line: line });
        }
        continue;
      }
      tokens.push({ type: "bad", value: ch, line: line });
      i++;
    }
    return tokens;
  }

  // ---------------- Parser ----------------
  function parse(code) {
    if (typeof code !== "string" || !code.trim()) {
      return { ok: false, partial: false, ast: null, warnings: [], error: "Empty OpenUI Lang input" };
    }
    var tokens = tokenize(code);
    var pos = 0;
    var warnings = [];

    function peek(offset) {
      return tokens[pos + (offset || 0)] || null;
    }
    function skipSep() {
      while (peek() && (peek().type === "nl" || peek().type === ";")) pos++;
    }
    function skipNL() {
      while (peek() && peek().type === "nl") pos++;
    }
    function next() {
      return tokens[pos++] || null;
    }

    function parseExpr() {
      skipNL();
      var t = peek();
      if (!t) return null;
      if (t.type === "str") {
        next();
        if (t.unclosed) warnings.push("Line " + t.line + ": unclosed string literal");
        return { kind: "lit", value: t.value };
      }
      if (t.type === "num" || t.type === "bool" || t.type === "null") {
        next();
        return { kind: "lit", value: t.value };
      }
      if (t.type === "var") {
        next();
        return { kind: "var", name: t.value };
      }
      if (t.type === "[") {
        next();
        var items = [];
        skipNL();
        while (peek() && peek().type !== "]") {
          var item = parseExpr();
          if (item) items.push(item);
          skipNL();
          if (peek() && peek().type === ",") { next(); skipNL(); }
          else if (peek() && peek().type !== "]") {
            warnings.push("Line " + peek().line + ": expected ',' or ']' in array");
            break;
          }
        }
        if (peek() && peek().type === "]") next();
        else warnings.push("Line " + t.line + ": unclosed '[' array");
        return { kind: "array", items: items };
      }
      if (t.type === "{") {
        next();
        var entries = {};
        skipNL();
        while (peek() && peek().type !== "}") {
          var kTok = peek();
          if (!kTok || (kTok.type !== "id" && kTok.type !== "str")) {
            warnings.push("Line " + (kTok ? kTok.line : t.line) + ": expected object key");
            break;
          }
          next();
          skipNL();
          if (peek() && (peek().type === ":" || peek().type === "=")) {
            next();
          } else {
            warnings.push("Line " + kTok.line + ": expected ':' after object key '" + kTok.value + "'");
          }
          var val = parseExpr();
          entries[String(kTok.value)] = val || { kind: "lit", value: null };
          skipNL();
          if (peek() && peek().type === ",") { next(); skipNL(); }
          else if (peek() && peek().type !== "}") {
            warnings.push("Line " + peek().line + ": expected ',' or '}' in object");
            break;
          }
        }
        if (peek() && peek().type === "}") next();
        else warnings.push("Line " + t.line + ": unclosed '{' object");
        return { kind: "object", entries: entries };
      }
      if (t.type === "id") {
        next();
        if (peek() && peek().type === "(") {
          return parseCall(t.value, t.line);
        }
        return { kind: "ref", name: t.value, line: t.line };
      }
      warnings.push("Line " + t.line + ": unexpected token '" + t.value + "'");
      next();
      return null;
    }

    function parseCall(name, line) {
      next(); // consume '('
      var args = [];
      var props = {};
      skipNL();
      while (peek() && peek().type !== ")") {
        var cur = peek();
        var after = peek(1);
        if (cur && cur.type === "id" && after && (after.type === "=" || after.type === ":")) {
          var propName = cur.value;
          pos += 2;
          var pVal = parseExpr();
          props[propName] = pVal || { kind: "lit", value: null };
        } else {
          var aVal = parseExpr();
          if (aVal) args.push(aVal);
        }
        skipNL();
        if (peek() && peek().type === ",") { next(); skipNL(); }
        else if (peek() && peek().type !== ")") {
          warnings.push("Line " + peek().line + ": expected ',' or ')' in " + name + "()");
          break;
        }
      }
      if (peek() && peek().type === ")") next();
      else warnings.push("Line " + line + ": unclosed '(' in " + name + "()");
      return { kind: "call", name: name, args: args, props: props, line: line };
    }

    var symbols = {};
    var lastExpr = null;
    skipSep();
    while (peek()) {
      var cur = peek();
      var after = peek(1);
      if (cur.type === "id" && after && after.type === "=") {
        var symName = cur.value;
        pos += 2;
        var rhs = parseExpr();
        if (rhs) {
          symbols[symName] = rhs;
          lastExpr = rhs;
        } else {
          warnings.push("Line " + cur.line + ": missing expression after '" + symName + " ='");
        }
      } else {
        var expr = parseExpr();
        if (expr) lastExpr = expr;
      }
      skipSep();
    }

    var rawRoot = symbols.root || lastExpr;
    if (!rawRoot) {
      return {
        ok: false,
        partial: false,
        ast: null,
        warnings: warnings,
        error: warnings[0] || "Could not parse any OpenUI component"
      };
    }

    // Two-pass symbol resolution with cycle detection
    function resolveNode(node, stack) {
      if (!node || typeof node !== "object") return node;
      if (node.kind === "ref") {
        if (Object.prototype.hasOwnProperty.call(symbols, node.name)) {
          if (stack.indexOf(node.name) !== -1) {
            warnings.push("Line " + node.line + ": cyclic reference to '" + node.name + "'");
            return { kind: "call", name: "Placeholder", args: [{ kind: "lit", value: "Cycle: " + node.name }], props: {} };
          }
          return resolveNode(symbols[node.name], stack.concat([node.name]));
        }
        warnings.push("Line " + node.line + ": unresolved identifier '" + node.name + "'");
        return { kind: "call", name: "Placeholder", args: [{ kind: "lit", value: node.name }], props: {} };
      }
      if (node.kind === "array") {
        return { kind: "array", items: node.items.map(function (it) { return resolveNode(it, stack); }) };
      }
      if (node.kind === "object") {
        var nextEntries = {};
        Object.keys(node.entries).forEach(function (k) {
          nextEntries[k] = resolveNode(node.entries[k], stack);
        });
        return { kind: "object", entries: nextEntries };
      }
      if (node.kind === "call") {
        var nextProps = {};
        Object.keys(node.props).forEach(function (k) {
          nextProps[k] = resolveNode(node.props[k], stack);
        });
        return {
          kind: "call",
          name: node.name,
          args: node.args.map(function (a) { return resolveNode(a, stack); }),
          props: nextProps
        };
      }
      return node;
    }

    var resolved = resolveNode(rawRoot, symbols.root ? ["root"] : []);
    if (!resolved || resolved.kind !== "call") {
      return {
        ok: false,
        partial: false,
        ast: null,
        warnings: warnings,
        error: warnings[0] || "Root expression must be a component call"
      };
    }

    return {
      ok: true,
      partial: warnings.length > 0,
      ast: resolved,
      warnings: warnings,
      error: null
    };
  }

  // ---------------- AST Value Helpers ----------------
  function toPlain(node) {
    if (!node) return null;
    if (node.kind === "lit") return node.value;
    if (node.kind === "var") return "$" + node.name;
    if (node.kind === "array") return node.items.map(toPlain);
    if (node.kind === "object") {
      var o = {};
      Object.keys(node.entries).forEach(function (k) { o[k] = toPlain(node.entries[k]); });
      return o;
    }
    return node;
  }

  function toText(node, fallback) {
    if (!node) return fallback || "";
    if (node.kind === "lit") return node.value == null ? "" : String(node.value);
    if (node.kind === "var") return node.name;
    return fallback || "";
  }

  function collectChildren(node, startIndex, propKeys) {
    var keys = propKeys || ["children", "items", "panels", "content", "main"];
    for (var i = 0; i < keys.length; i++) {
      var p = node.props[keys[i]];
      if (p) {
        if (p.kind === "array") return p.items;
        return [p];
      }
    }
    var sliced = node.args.slice(startIndex || 0);
    if (sliced.length === 1 && sliced[0].kind === "array") return sliced[0].items;
    return sliced;
  }

  // ---------------- Shadow DOM Theme Styles ----------------
  function buildStyles(theme) {
    var dark = theme === "dark";
    return [
      ":host { display: block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif; font-size: 13px; line-height: 1.45; color: var(--oui-fg); }",
      "* { box-sizing: border-box; }",
      ".oui-root {",
      "  --oui-bg: " + (dark ? "#161513" : "#faf9f6") + ";",
      "  --oui-card: " + (dark ? "#1e1d1a" : "#ffffff") + ";",
      "  --oui-muted-bg: " + (dark ? "#262420" : "#f2f0ea") + ";",
      "  --oui-border: " + (dark ? "#34322d" : "#e2dfd7") + ";",
      "  --oui-fg: " + (dark ? "#edeae2" : "#1c1b18") + ";",
      "  --oui-muted: " + (dark ? "#a5a096" : "#625e56") + ";",
      "  --oui-accent: " + (dark ? "#7da6ff" : "#2563eb") + ";",
      "  --oui-accent-fg: " + (dark ? "#0f172a" : "#ffffff") + ";",
      "  --oui-ok: " + (dark ? "#4ade80" : "#15803d") + ";",
      "  --oui-warn: " + (dark ? "#fbbf24" : "#b45309") + ";",
      "  --oui-err: " + (dark ? "#f87171" : "#b91c1c") + ";",
      "  background: var(--oui-bg); color: var(--oui-fg); padding: 14px; border-radius: 8px; border: 1px solid var(--oui-border);",
      "}",
      ".oui-stack { display: flex; flex-direction: column; gap: 10px; }",
      ".oui-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }",
      ".oui-grid { display: grid; gap: 10px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }",
      ".oui-split { display: grid; gap: 12px; grid-template-columns: minmax(140px, 210px) 1fr; }",
      "@media (max-width: 560px) { .oui-split { grid-template-columns: 1fr; } }",
      ".oui-card { background: var(--oui-card); border: 1px solid var(--oui-border); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }",
      ".oui-card-title { font-weight: 600; font-size: 13px; }",
      ".oui-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; padding-bottom: 8px; border-bottom: 1px solid var(--oui-border); }",
      ".oui-header-title { font-size: 15px; font-weight: 700; }",
      ".oui-header-sub { font-size: 12px; color: var(--oui-muted); }",
      ".oui-nav { display: flex; flex-direction: column; gap: 4px; background: var(--oui-muted-bg); border: 1px solid var(--oui-border); border-radius: 8px; padding: 8px; }",
      ".oui-nav-btn { all: unset; cursor: pointer; display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; border-radius: 6px; font-size: 12px; color: var(--oui-fg); }",
      ".oui-nav-btn:hover { background: var(--oui-card); }",
      ".oui-nav-btn:focus-visible { outline: 2px solid var(--oui-accent); outline-offset: 1px; }",
      ".oui-nav-btn[aria-current='page'] { background: var(--oui-accent); color: var(--oui-accent-fg); font-weight: 600; }",
      ".oui-tabs-bar { display: flex; flex-wrap: wrap; gap: 6px; border-bottom: 1px solid var(--oui-border); padding-bottom: 6px; margin-bottom: 8px; }",
      ".oui-tab-btn { all: unset; cursor: pointer; padding: 5px 10px; border-radius: 6px; font-size: 12px; color: var(--oui-muted); border: 1px solid transparent; }",
      ".oui-tab-btn:hover { background: var(--oui-muted-bg); color: var(--oui-fg); }",
      ".oui-tab-btn[aria-selected='true'] { background: var(--oui-accent); color: var(--oui-accent-fg); font-weight: 600; }",
      ".oui-tab-btn:focus-visible { outline: 2px solid var(--oui-accent); outline-offset: 1px; }",
      ".oui-metrics { display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); }",
      ".oui-stat { background: var(--oui-card); border: 1px solid var(--oui-border); border-radius: 8px; padding: 10px; }",
      ".oui-stat-label { font-size: 11px; color: var(--oui-muted); text-transform: uppercase; letter-spacing: .04em; }",
      ".oui-stat-val { font-size: 18px; font-weight: 700; margin-top: 2px; }",
      ".oui-stat-delta { font-size: 11px; color: var(--oui-ok); margin-top: 2px; }",
      ".oui-table-wrap { overflow-x: auto; border: 1px solid var(--oui-border); border-radius: 8px; background: var(--oui-card); }",
      "table { width: 100%; border-collapse: collapse; font-size: 12px; }",
      "th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--oui-border); }",
      "th { font-weight: 600; background: var(--oui-muted-bg); color: var(--oui-muted); }",
      "th.sortable { padding: 0; }",
      ".oui-sort-btn { all: unset; display: block; width: 100%; padding: 7px 10px; cursor: pointer; font: inherit; font-weight: 600; color: inherit; box-sizing: border-box; }",
      ".oui-sort-btn:hover { color: var(--oui-fg); }",
      ".oui-sort-btn:focus-visible { outline: 2px solid var(--oui-accent); outline-offset: -2px; }",
      "tr:last-child td { border-bottom: 0; }",
      ".oui-badge { display: inline-flex; align-items: center; font-size: 11px; font-weight: 600; padding: 2px 7px; border-radius: 999px; border: 1px solid var(--oui-border); background: var(--oui-muted-bg); }",
      ".oui-badge.ok { color: var(--oui-ok); border-color: var(--oui-ok); }",
      ".oui-badge.warn { color: var(--oui-warn); border-color: var(--oui-warn); }",
      ".oui-badge.err { color: var(--oui-err); border-color: var(--oui-err); }",
      ".oui-alert { padding: 10px 12px; border-radius: 8px; border: 1px solid var(--oui-border); background: var(--oui-muted-bg); font-size: 12px; }",
      ".oui-alert.ok { border-color: var(--oui-ok); }",
      ".oui-alert.warn { border-color: var(--oui-warn); }",
      ".oui-alert.err { border-color: var(--oui-err); }",
      ".oui-alert-title { font-weight: 600; margin-bottom: 2px; }",
      ".oui-empty { text-align: center; padding: 18px 12px; border: 1px dashed var(--oui-border); border-radius: 8px; color: var(--oui-muted); }",
      ".oui-field { display: flex; flex-direction: column; gap: 4px; }",
      ".oui-label { font-size: 12px; font-weight: 500; color: var(--oui-muted); }",
      ".oui-input, .oui-select { width: 100%; font: inherit; font-size: 12px; padding: 7px 9px; border-radius: 6px; border: 1px solid var(--oui-border); background: var(--oui-card); color: var(--oui-fg); }",
      ".oui-input:focus, .oui-select:focus { outline: 2px solid var(--oui-accent); outline-offset: 1px; }",
      ".oui-btn { font: inherit; font-size: 12px; font-weight: 600; padding: 6px 11px; border-radius: 6px; border: 1px solid var(--oui-border); background: var(--oui-card); color: var(--oui-fg); cursor: pointer; }",
      ".oui-btn.primary { background: var(--oui-accent); color: var(--oui-accent-fg); border-color: var(--oui-accent); }",
      ".oui-btn:focus-visible { outline: 2px solid var(--oui-accent); outline-offset: 1px; }",
      ".oui-cmd { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--oui-accent); background: var(--oui-card); }",
      ".oui-cmd-prompt { font-family: ui-monospace, monospace; font-weight: 700; color: var(--oui-accent); }",
      ".oui-cmd input { flex: 1; border: 0; outline: 0; background: transparent; color: var(--oui-fg); font: inherit; font-size: 12px; }",
      ".oui-unknown { border: 1px dashed var(--oui-border); border-radius: 8px; padding: 10px; background: var(--oui-muted-bg); display: flex; flex-direction: column; gap: 6px; }",
      ".oui-unknown-head { font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: var(--oui-muted); }",
      ".oui-text { margin: 0; color: var(--oui-fg); }",
      ".oui-muted { color: var(--oui-muted); font-size: 12px; }"
    ].join("\n");
  }

  // ---------------- DOM Renderer (strictly DOM API + textContent) ----------------
  function el(doc, tag, className, text) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = String(text);
    return node;
  }

  function renderNode(doc, node) {
    if (!node) return el(doc, "span", "oui-muted", "");
    if (node.kind === "lit") return el(doc, "span", "", node.value == null ? "" : String(node.value));
    if (node.kind === "var") return el(doc, "span", "oui-badge", node.name);
    if (node.kind === "array") {
      var wrap = el(doc, "div", "oui-stack");
      node.items.forEach(function (it) { wrap.appendChild(renderNode(doc, it)); });
      return wrap;
    }
    if (node.kind !== "call") return el(doc, "span", "oui-muted", String(toPlain(node)));

    var name = node.name;
    var args = node.args || [];
    var props = node.props || {};

    if (name === "SplitLayout") {
      var split = el(doc, "div", "oui-split");
      var sb = props.sidebar || args[0];
      var mn = props.main || args[1];
      split.appendChild(renderNode(doc, sb));
      split.appendChild(renderNode(doc, mn));
      return split;
    }

    if (name === "Stack" || name === "Row") {
      var box = el(doc, "div", name === "Row" ? "oui-row" : "oui-stack");
      var gap = toPlain(props.gap);
      if (typeof gap === "number") box.style.gap = gap + "px";
      collectChildren(node, 0, ["children", "items"]).forEach(function (ch) {
        box.appendChild(renderNode(doc, ch));
      });
      return box;
    }

    if (name === "Grid") {
      var grid = el(doc, "div", "oui-grid");
      var colsNode = props.cols != null ? props.cols : (args[0] && args[0].kind === "array" && args[1] && args[1].kind === "lit" ? args[1] : null);
      var cols = toPlain(colsNode);
      if (typeof cols === "number" && cols > 0 && cols <= 6) {
        grid.style.gridTemplateColumns = "repeat(" + cols + ", minmax(0, 1fr))";
      }
      var gridKids = props.children || props.items
        ? collectChildren(node, 0, ["children", "items"])
        : (args[0] && args[0].kind === "array" ? args[0].items : args);
      gridKids.forEach(function (ch) {
        grid.appendChild(renderNode(doc, ch));
      });
      return grid;
    }

    if (name === "Card") {
      var card = el(doc, "div", "oui-card");
      var titleNode = props.title || (args[0] && args[0].kind !== "array" && args[0].kind !== "call" ? args[0] : null);
      var childStart = titleNode === args[0] ? 1 : 0;
      if (titleNode) card.appendChild(el(doc, "div", "oui-card-title", toText(titleNode)));
      collectChildren(node, childStart, ["children", "content", "items"]).forEach(function (ch) {
        card.appendChild(renderNode(doc, ch));
      });
      return card;
    }

    if (name === "Header") {
      var hdr = el(doc, "div", "oui-header");
      var left = el(doc, "div", "");
      left.appendChild(el(doc, "div", "oui-header-title", toText(props.title || args[0], "Header")));
      var second = props.subtitle || props.badge || args[1];
      if (second) {
        if (second.kind === "call") {
          var rightSlot = el(doc, "div", "oui-row");
          rightSlot.appendChild(renderNode(doc, second));
          hdr.appendChild(left);
          hdr.appendChild(rightSlot);
        } else {
          left.appendChild(el(doc, "div", "oui-header-sub", toText(second)));
          hdr.appendChild(left);
        }
      } else {
        hdr.appendChild(left);
      }
      var acts = props.actions || args[2];
      if (acts) {
        var actWrap = el(doc, "div", "oui-row");
        (acts.kind === "array" ? acts.items : [acts]).forEach(function (a) {
          actWrap.appendChild(renderNode(doc, a));
        });
        hdr.appendChild(actWrap);
      }
      return hdr;
    }

    if (name === "NavList") {
      var nav = el(doc, "div", "oui-nav");
      var rawItems = props.items || args[0];
      var items = rawItems && rawItems.kind === "array" ? rawItems.items : [];
      var activeRaw = toPlain(props.active != null ? props.active : args[1]);
      var activeIdx = 0;
      if (typeof activeRaw === "number" && activeRaw >= 0 && activeRaw < items.length) {
        activeIdx = activeRaw;
      } else if (typeof activeRaw === "string") {
        for (var ni = 0; ni < items.length; ni++) {
          var lbl = items[ni].kind === "object" ? toText(items[ni].entries.label) : toText(items[ni]);
          if (lbl === activeRaw) { activeIdx = ni; break; }
        }
      }
      var btns = [];
      items.forEach(function (item, idx) {
        var label = item.kind === "object" ? toText(item.entries.label || item.entries.title, "Item " + (idx + 1)) : toText(item, "Item " + (idx + 1));
        var badge = item.kind === "object" && item.entries.badge ? toText(item.entries.badge) : "";
        var b = el(doc, "button", "oui-nav-btn");
        b.type = "button";
        b.appendChild(el(doc, "span", "", label));
        if (badge) b.appendChild(el(doc, "span", "oui-badge", badge));
        if (idx === activeIdx) b.setAttribute("aria-current", "page");
        b.addEventListener("click", function () {
          btns.forEach(function (other, j) {
            if (j === idx) other.setAttribute("aria-current", "page");
            else other.removeAttribute("aria-current");
          });
        });
        btns.push(b);
        nav.appendChild(b);
      });
      return nav;
    }

    if (name === "Tabs") {
      var tabWrap = el(doc, "div", "oui-card");
      var bar = el(doc, "div", "oui-tabs-bar");
      bar.setAttribute("role", "tablist");
      var panelHost = el(doc, "div", "oui-stack");
      var rawTabs = props.tabs || props.items || args[0];
      var tabList = rawTabs && rawTabs.kind === "array" ? rawTabs.items : args;
      var parsedTabs = tabList.map(function (t, idx) {
        if (t.kind === "call" && t.name === "Tab") {
          var tLabel = toText(t.props.label || t.props.title || t.args[0], "Tab " + (idx + 1));
          var tKids = collectChildren(t, t.args[0] && t.args[0].kind === "lit" ? 1 : 0, ["content", "children"]);
          return { label: tLabel, children: tKids };
        }
        if (t.kind === "object") {
          var oLabel = toText(t.entries.label || t.entries.title, "Tab " + (idx + 1));
          var oContent = t.entries.content || t.entries.children;
          return { label: oLabel, children: oContent ? (oContent.kind === "array" ? oContent.items : [oContent]) : [] };
        }
        return { label: toText(t, "Tab " + (idx + 1)), children: [el(doc, "div", "oui-muted", toText(t) + " content")] };
      });
      var tabBtns = [];
      function showTab(i) {
        tabBtns.forEach(function (b, j) { b.setAttribute("aria-selected", j === i ? "true" : "false"); });
        while (panelHost.firstChild) panelHost.removeChild(panelHost.firstChild);
        var chosen = parsedTabs[i];
        if (!chosen || !chosen.children.length) {
          panelHost.appendChild(el(doc, "div", "oui-muted", "Empty tab panel"));
          return;
        }
        chosen.children.forEach(function (ch) {
          if (ch && ch.nodeType === 1) panelHost.appendChild(ch);
          else panelHost.appendChild(renderNode(doc, ch));
        });
      }
      parsedTabs.forEach(function (pt, idx) {
        var tb = el(doc, "button", "oui-tab-btn", pt.label);
        tb.type = "button";
        tb.setAttribute("role", "tab");
        tb.addEventListener("click", function () { showTab(idx); });
        tabBtns.push(tb);
        bar.appendChild(tb);
      });
      tabWrap.appendChild(bar);
      tabWrap.appendChild(panelHost);
      if (parsedTabs.length) showTab(0);
      return tabWrap;
    }

    if (name === "MetricRow") {
      var mRow = el(doc, "div", "oui-metrics");
      collectChildren(node, 0, ["items", "children"]).forEach(function (ch) {
        mRow.appendChild(renderNode(doc, ch));
      });
      return mRow;
    }

    if (name === "Stat") {
      var st = el(doc, "div", "oui-stat");
      st.appendChild(el(doc, "div", "oui-stat-label", toText(props.label || args[0], "Metric")));
      st.appendChild(el(doc, "div", "oui-stat-val", toText(props.value || args[1], "0")));
      var delta = props.delta || args[2];
      if (delta) st.appendChild(el(doc, "div", "oui-stat-delta", toText(delta)));
      return st;
    }

    if (name === "DataTable") {
      var tw = el(doc, "div", "oui-table-wrap");
      var tbl = el(doc, "table");
      var colsRaw = toPlain(props.cols || props.columns || args[0]);
      var cols = Array.isArray(colsRaw) ? colsRaw.map(String) : ["Column"];
      var rowsRaw = toPlain(props.rows || args[1]);
      var rows = Array.isArray(rowsRaw)
        ? rowsRaw.map(function (r) { return Array.isArray(r) ? r.map(String) : [String(r)]; })
        : [[typeof rowsRaw === "string" ? rowsRaw : "Sample row"]];
      var sortable = Boolean(toPlain(props.sortable != null ? props.sortable : args[2]));
      var sortCol = -1;
      var sortAsc = true;

      var thead = el(doc, "thead");
      var htr = el(doc, "tr");
      var tbody = el(doc, "tbody");

      function drawRows() {
        while (tbody.firstChild) tbody.removeChild(tbody.firstChild);
        var list = rows.slice();
        if (sortCol >= 0) {
          list.sort(function (a, b) {
            var av = a[sortCol] || "";
            var bv = b[sortCol] || "";
            return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
          });
        }
        list.forEach(function (r) {
          var tr = el(doc, "tr");
          cols.forEach(function (_, ci) { tr.appendChild(el(doc, "td", "", r[ci] != null ? r[ci] : "")); });
          tbody.appendChild(tr);
        });
      }

      cols.forEach(function (c, ci) {
        var th = el(doc, "th", sortable ? "sortable" : "");
        if (sortable) {
          var sBtn = el(doc, "button", "oui-sort-btn", c);
          sBtn.type = "button";
          sBtn.addEventListener("click", function () {
            if (sortCol === ci) sortAsc = !sortAsc;
            else { sortCol = ci; sortAsc = true; }
            drawRows();
          });
          th.appendChild(sBtn);
        } else {
          th.textContent = c;
        }
        htr.appendChild(th);
      });
      thead.appendChild(htr);
      tbl.appendChild(thead);
      tbl.appendChild(tbody);
      drawRows();
      tw.appendChild(tbl);
      return tw;
    }

    if (name === "Badge") {
      var tone = toText(props.tone || args[1]);
      var cls = "oui-badge" + (tone === "ok" || tone === "warn" || tone === "err" ? " " + tone : "");
      return el(doc, "span", cls, toText(props.text || props.label || args[0], "Badge"));
    }

    if (name === "Alert") {
      var aTone = toText(props.tone || args[2]);
      var aCls = "oui-alert" + (aTone === "ok" || aTone === "warn" || aTone === "err" ? " " + aTone : "");
      var al = el(doc, "div", aCls);
      al.appendChild(el(doc, "div", "oui-alert-title", toText(props.title || args[0], "Notice")));
      var body = props.body || args[1];
      if (body) al.appendChild(el(doc, "div", "oui-muted", toText(body)));
      return al;
    }

    if (name === "Text") {
      return el(doc, "p", "oui-text", toText(props.content || props.text || args[0], ""));
    }

    if (name === "EmptyState") {
      var em = el(doc, "div", "oui-empty");
      em.appendChild(el(doc, "div", "oui-card-title", toText(props.title || args[0], "Nothing here yet")));
      if (props.body || args[1]) em.appendChild(el(doc, "div", "oui-muted", toText(props.body || args[1])));
      if (props.action || args[2]) {
        var aWrap = el(doc, "div", "oui-row");
        aWrap.style.justifyContent = "center";
        aWrap.style.marginTop = "8px";
        aWrap.appendChild(renderNode(doc, props.action || args[2]));
        em.appendChild(aWrap);
      }
      return em;
    }

    if (name === "Form") {
      var form = el(doc, "div", "oui-card");
      var formFields = props.fields || props.children
        ? collectChildren(node, 0, ["fields", "children"])
        : (args[0] && args[0].kind === "array" ? args[0].items : (args[0] ? [args[0]] : []));
      formFields.forEach(function (ch) {
        form.appendChild(renderNode(doc, ch));
      });
      var submitLbl = toText(props.submitLabel || (args[1] && args[1].kind === "lit" ? args[1] : null));
      if (submitLbl) {
        var sbBtn = el(doc, "button", "oui-btn primary", submitLbl);
        sbBtn.type = "button";
        sbBtn.addEventListener("click", function () { sbBtn.textContent = submitLbl + " ✓"; });
        form.appendChild(sbBtn);
      }
      return form;
    }

    if (name === "Input") {
      var f = el(doc, "div", "oui-field");
      var lbl = toText(props.label || args[0]);
      if (lbl) f.appendChild(el(doc, "label", "oui-label", lbl));
      var inp = el(doc, "input", "oui-input");
      inp.type = "text";
      inp.placeholder = toText(props.placeholder || args[1], "");
      inp.value = toText(props.value || args[2], "");
      f.appendChild(inp);
      return f;
    }

    if (name === "CommandInput") {
      var cmd = el(doc, "div", "oui-cmd");
      cmd.appendChild(el(doc, "span", "oui-cmd-prompt", ">_"));
      var cInp = el(doc, "input");
      cInp.type = "text";
      cInp.placeholder = toText(props.placeholder || args[0], "Type a command...");
      cmd.appendChild(cInp);
      return cmd;
    }

    if (name === "CommandShell") {
      var shell = el(doc, "div", "oui-stack");
      if (props.search && props.search.kind === "call") {
        shell.appendChild(renderNode(doc, props.search));
      } else {
        var cBar = el(doc, "div", "oui-cmd");
        cBar.appendChild(el(doc, "span", "oui-cmd-prompt", ">_"));
        var sInp = el(doc, "input");
        sInp.type = "text";
        sInp.placeholder = toText(props.placeholder || args[0], "Search or run a command...");
        cBar.appendChild(sInp);
        shell.appendChild(cBar);
      }
      var panelGrid = el(doc, "div", "oui-grid");
      collectChildren(node, props.search ? 0 : (args[0] && args[0].kind === "lit" ? 1 : 0), ["panels", "children"]).forEach(function (p) {
        panelGrid.appendChild(renderNode(doc, p));
      });
      shell.appendChild(panelGrid);
      return shell;
    }

    if (name === "Select") {
      var sf = el(doc, "div", "oui-field");
      var sLbl = toText(props.label || args[0]);
      if (sLbl) sf.appendChild(el(doc, "label", "oui-label", sLbl));
      var sel = el(doc, "select", "oui-select");
      var opts = toPlain(props.options || args[1]);
      (Array.isArray(opts) ? opts : ["Option 1"]).forEach(function (o) {
        var op = el(doc, "option", "", String(o));
        op.value = String(o);
        sel.appendChild(op);
      });
      sf.appendChild(sel);
      return sf;
    }

    if (name === "Button") {
      var bLbl = toText(props.label || props.text || args[0], "Action");
      var bVar = toText(props.variant || args[1]);
      var btn = el(doc, "button", "oui-btn" + (bVar === "primary" ? " primary" : ""), bLbl);
      btn.type = "button";
      btn.addEventListener("click", function () {
        btn.textContent = btn.textContent.indexOf(" ✓") === -1 ? bLbl + " ✓" : bLbl;
      });
      return btn;
    }

    // Graceful structural wireframe box for any unknown component
    var boxEl = el(doc, "div", "oui-unknown");
    boxEl.appendChild(el(doc, "div", "oui-unknown-head", name));
    var scalars = [];
    Object.keys(props).forEach(function (k) {
      if (k === "href" || k === "src") {
        var safe = sanitizeUrl(toText(props[k]));
        if (safe) scalars.push(k + "=" + safe);
        return;
      }
      var pv = props[k];
      if (pv && (pv.kind === "lit" || pv.kind === "var")) {
        scalars.push(k + "=" + toText(pv));
      }
    });
    args.forEach(function (a) {
      if (a && (a.kind === "lit" || a.kind === "var")) scalars.push(toText(a));
    });
    if (scalars.length) boxEl.appendChild(el(doc, "div", "oui-muted", scalars.join(" · ")));
    args.forEach(function (a) {
      if (a && (a.kind === "call" || a.kind === "array")) boxEl.appendChild(renderNode(doc, a));
    });
    Object.keys(props).forEach(function (k) {
      var pv = props[k];
      if (pv && (pv.kind === "call" || pv.kind === "array")) boxEl.appendChild(renderNode(doc, pv));
    });
    return boxEl;
  }

  function mount(containerEl, opts) {
    var noop = function () {};
    if (!containerEl) {
      return { ok: false, partial: false, warnings: [], error: "Missing container element", unmount: noop };
    }
    var code = opts && typeof opts.code === "string" ? opts.code : "";
    var theme = opts && opts.theme === "dark" ? "dark" : "light";
    var parsed = parse(code);
    if (!parsed.ok || !parsed.ast) {
      return {
        ok: false,
        partial: false,
        warnings: parsed.warnings || [],
        error: parsed.error || "Failed to parse OpenUI Lang",
        unmount: noop
      };
    }

    var doc = containerEl.ownerDocument || (typeof document !== "undefined" ? document : null);
    if (!doc) {
      return { ok: false, partial: false, warnings: parsed.warnings, error: "No DOM document available", unmount: noop };
    }

    var shadow = containerEl.shadowRoot || (typeof containerEl.attachShadow === "function" ? containerEl.attachShadow({ mode: "open" }) : containerEl);
    while (shadow.firstChild) shadow.removeChild(shadow.firstChild);

    var styleEl = doc.createElement("style");
    styleEl.textContent = buildStyles(theme);
    shadow.appendChild(styleEl);

    var rootEl = el(doc, "div", "oui-root");
    rootEl.appendChild(renderNode(doc, parsed.ast));
    shadow.appendChild(rootEl);

    return {
      ok: true,
      partial: Boolean(parsed.partial),
      warnings: parsed.warnings || [],
      error: null,
      unmount: function () {
        while (shadow.firstChild) shadow.removeChild(shadow.firstChild);
      }
    };
  }

  rootGlobal.GrillOpenUIPreview = {
    parse: parse,
    mount: mount
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
