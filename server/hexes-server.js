#!/usr/bin/env node
// Hexes language server: finds hex color strings (#rgb, #rgba, #rrggbb,
// #rrggbbaa) and reports them to the editor as document colors (inline
// swatches) and as hover cards with a rendered color square.
// No dependencies: speaks JSON-RPC over stdio directly.
"use strict";

// ---------------------------------------------------------------------------
// Color parsing
// ---------------------------------------------------------------------------

// `#` not preceded by a word char or `&` (skips HTML entities like &#123; and
// things like `foo#bar`), followed by 3/4/6/8 hex digits, not followed by
// another word char.
const HEX_RE = /(?<![\w&#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;

function parseHex(hex) {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}

function findColors(text) {
  const out = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let line = 0; line < lines.length; line++) {
    HEX_RE.lastIndex = 0;
    let m;
    // JS string indices are UTF-16 code units, which is LSP's default encoding.
    while ((m = HEX_RE.exec(lines[line])) !== null) {
      out.push({
        hex: m[0],
        rgba: parseHex(m[0]),
        range: {
          start: { line, character: m.index },
          end: { line, character: m.index + m[0].length },
        },
      });
    }
  }
  return out;
}

const round = (x, d = 0) => Number(x.toFixed(d));
const toHex2 = (x) => Math.round(x).toString(16).padStart(2, "0");

function toHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h: round(h), s: round(s * 100), l: round(l * 100) };
}

/** The text forms of a color, shared by the hover card and the copy actions. */
function formats(rgba) {
  const { r, g, b, a } = rgba;
  const { h, s, l } = toHsl(rgba);
  const alpha = a < 1 ? ` / ${round(a * 100)}%` : "";
  return {
    hex: `#${toHex2(r)}${toHex2(g)}${toHex2(b)}${a < 1 ? toHex2(a * 255) : ""}`,
    rgb: `rgb(${r} ${g} ${b}${alpha})`,
    hsl: `hsl(${h} ${s}% ${l}%${alpha})`,
  };
}

// ---------------------------------------------------------------------------
// Hover card
// ---------------------------------------------------------------------------

// Zed renders hover images at their own size, capped to the popup width, with
// a 4px right margin (`mr_1`). The bar is wider than the text lines below it
// so it sets the popup width, and starts 4px in so both sides look even.
const SWATCH_INSET = 4;
const SWATCH_W = 240;
const SWATCH_H = 40;

function swatchSvg({ r, g, b, a }) {
  const fill = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
  const box = `x="${SWATCH_INSET + 0.5}" y="0.5" width="${SWATCH_W - 1}" height="${SWATCH_H - 1}" rx="6"`;
  const checker = a < 1
    ? `<defs><pattern id="c" width="16" height="16" patternUnits="userSpaceOnUse">` +
      `<rect width="16" height="16" fill="#ffffff"/>` +
      `<rect width="8" height="8" fill="#c8c8c8"/>` +
      `<rect x="8" y="8" width="8" height="8" fill="#c8c8c8"/></pattern></defs>` +
      `<rect ${box} fill="url(#c)"/>`
    : "";
  const total = SWATCH_INSET + SWATCH_W;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${SWATCH_H}" viewBox="0 0 ${total} ${SWATCH_H}">` +
    checker +
    `<rect ${box} fill="${fill}" fill-opacity="${round(a, 3)}"/>` +
    `<rect ${box} fill="none" stroke="#808080" stroke-opacity="0.7" stroke-width="1"/>` +
    `</svg>`
  );
}

const COPY_HINT = process.platform === "darwin" ? "⌘." : "Ctrl+.";

function hoverMarkdown(color) {
  const f = formats(color.rgba);
  const svg = Buffer.from(swatchSvg(color.rgba)).toString("base64");
  return [
    `![${f.hex}](data:image/svg+xml;base64,${svg})`,
    "",
    `\`${f.hex}\`\\`,
    `\`${f.rgb}\`\\`,
    `\`${f.hsl}\``,
    "",
    `*${COPY_HINT} to copy*`,
  ].join("\n");
}

const before = (p, q) => p.line < q.line || (p.line === q.line && p.character < q.character);
const contains = (range, pos) => !before(pos, range.start) && !before(range.end, pos);

// ---------------------------------------------------------------------------
// User settings: which files get colors
// ---------------------------------------------------------------------------
//
// From Zed's settings.json:
//   "lsp": { "hexes": { "settings": {
//     "include": ["*.css", "**/themes/**"],    // optional; if set, ONLY these files
//     "exclude": ["*.min.*", "**/node_modules/**"]
//   } } }
//
// Patterns without a "/" match the file name (like .gitignore); patterns with
// a "/" match the full path. Supports *, **, ?, [abc] and {a,b}.

function globToRegExp(glob) {
  let re = "";
  let braces = 0;
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          re += "(?:.*/)?"; // "**/" matches zero or more directories
        } else {
          re += ".*";
        }
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") re += "[^/]";
    else if (c === "{") {
      braces++;
      re += "(?:";
    } else if (c === "}" && braces > 0) {
      braces--;
      re += ")";
    } else if (c === "," && braces > 0) re += "|";
    else if (c === "[") {
      const close = glob.indexOf("]", i + 1);
      if (close === -1) re += "\\[";
      else {
        re += "[" + glob.slice(i + 1, close).replace(/^!/, "^").replace(/\\/g, "\\\\") + "]";
        i = close;
      }
    } else re += c.replace(/[.+^$(){}|\\]/g, "\\$&");
  }
  re += ")".repeat(braces); // tolerate an unclosed "{"
  return new RegExp(`^${re}$`, "i");
}

function compilePatterns(list) {
  if (!Array.isArray(list)) return null;
  const pats = list.filter((p) => typeof p === "string" && p.trim() !== "");
  return pats.map((raw) => {
    let p = raw.trim().replace(/^~(?=\/)/, require("os").homedir());
    if (!p.includes("/")) {
      const re = globToRegExp(p);
      return (path) => re.test(path.slice(path.lastIndexOf("/") + 1));
    }
    // Relative patterns like "src/**/*.css" match anywhere in the path.
    if (!p.startsWith("/") && !p.startsWith("**")) p = "**/" + p;
    const re = globToRegExp(p);
    return (path) => re.test(path);
  });
}

let include = null; // null = every file the editor sends us
let exclude = [];
// Where Zed draws the inline square. Zed puts it at the start of the range we
// report, so "back" reports an empty range at the end of the hex string.
let swatchPosition = "back";

function applySettings(raw) {
  if (!raw || typeof raw !== "object") return;
  const s = raw.hexes && typeof raw.hexes === "object" ? raw.hexes : raw;
  include = compilePatterns(s.include);
  if (include && include.length === 0) include = null;
  exclude = compilePatterns(s.exclude) ?? [];
  swatchPosition = s.swatchPosition === "front" ? "front" : "back";
  enabledCache.clear();
}

const enabledCache = new Map(); // uri -> boolean

function uriPath(uri) {
  try {
    return uri.startsWith("file:") ? require("url").fileURLToPath(uri).replace(/\\/g, "/") : decodeURIComponent(uri);
  } catch {
    return uri;
  }
}

function isEnabled(uri) {
  if (!enabledCache.has(uri)) {
    const path = uriPath(uri);
    const ok = (!include || include.some((m) => m(path))) && !exclude.some((m) => m(path));
    enabledCache.set(uri, ok);
  }
  return enabledCache.get(uri);
}

// ---------------------------------------------------------------------------
// LSP plumbing
// ---------------------------------------------------------------------------

const documents = new Map(); // uri -> text
const colorCache = new Map(); // uri -> findColors(text)

function colorsFor(uri) {
  if (!colorCache.has(uri)) colorCache.set(uri, findColors(documents.get(uri) ?? ""));
  return colorCache.get(uri);
}

function setText(uri, text) {
  documents.set(uri, text);
  colorCache.delete(uri);
}

function send(msg) {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...msg }), "utf8");
  process.stdout.write(`Content-Length: ${body.length}\r\n\r\n`);
  process.stdout.write(body);
}

let shuttingDown = false;
let canPullConfig = false;

// Server -> client requests (used for workspace/configuration).
let nextId = 1;
const pending = new Map();
function request(method, params) {
  const id = `hexes-${nextId++}`;
  send({ id, method, params });
  return new Promise((resolve) => pending.set(id, resolve));
}

// ---------------------------------------------------------------------------
// Copy to clipboard (run by the "Copy …" code actions)
// ---------------------------------------------------------------------------

const COPY_COMMAND = "hexes.copy";
const COPY_KIND = "refactor.rewrite";

const CLIPBOARD_TOOLS =
  process.platform === "darwin" ? [["pbcopy"]]
  : process.platform === "win32" ? [["clip"]]
  : [["wl-copy"], ["xclip", "-selection", "clipboard"], ["xsel", "--clipboard", "--input"]];

function tryClipboardTool([cmd, ...args], text) {
  return new Promise((resolve) => {
    let child;
    try {
      // stdout/stderr ignored: xclip/wl-copy fork a child that keeps them open.
      child = require("child_process").spawn(cmd, args, { stdio: ["pipe", "ignore", "ignore"] });
    } catch {
      return resolve(false);
    }
    child.on("error", () => resolve(false));
    child.on("exit", (code) => resolve(code === 0));
    child.stdin.on("error", () => {});
    child.stdin.end(text);
  });
}

async function copyToClipboard(text) {
  for (const tool of CLIPBOARD_TOOLS) if (await tryClipboardTool(tool, text)) return true;
  return false;
}

const overlaps = (a, b) => !before(a.end, b.start) && !before(b.end, a.start);

/** Is `kind` allowed by the client's `context.only` filter (prefix match)? */
function kindAllowed(only, kind) {
  if (!Array.isArray(only) || only.length === 0) return true;
  return only.some((k) => k === "" || kind === k || kind.startsWith(k + "."));
}

/** The real hex range for a colorPresentation request, whose range may be the
 * empty "back" range we reported at the end of the hex. */
function hexRangeFor(uri, range) {
  const hit = colorsFor(uri).find(
    (c) => (!before(range.start, c.range.start) && !before(c.range.end, range.end)) ||
      (c.range.end.line === range.start.line && c.range.end.character === range.start.character),
  );
  return hit ? hit.range : range;
}

async function pullConfiguration() {
  if (!canPullConfig) return;
  const result = await request("workspace/configuration", { items: [{ section: "hexes" }] });
  if (Array.isArray(result) && result[0]) applySettings(result[0]);
}

const requests = {
  initialize: (params) => {
    canPullConfig = !!params.capabilities?.workspace?.configuration;
    applySettings(params.initializationOptions);
    return {
      capabilities: {
        textDocumentSync: { openClose: true, change: 1 /* Full */ },
        colorProvider: true,
        hoverProvider: true,
        codeActionProvider: { codeActionKinds: [COPY_KIND] },
        executeCommandProvider: { commands: [COPY_COMMAND] },
      },
      serverInfo: { name: "hexes", version: "0.2.0" },
    };
  },
  shutdown: () => {
    shuttingDown = true;
    return null;
  },
  "textDocument/documentColor": ({ textDocument }) =>
    !isEnabled(textDocument.uri) ? [] : colorsFor(textDocument.uri).map(({ range, rgba }) => ({
      range: swatchPosition === "back" ? { start: range.end, end: range.end } : range,
      color: { red: rgba.r / 255, green: rgba.g / 255, blue: rgba.b / 255, alpha: rgba.a },
    })),
  "textDocument/colorPresentation": ({ textDocument, color, range }) => {
    const hex =
      "#" +
      [color.red, color.green, color.blue].map((c) => toHex2(c * 255)).join("") +
      (color.alpha < 1 ? toHex2(color.alpha * 255) : "");
    return [{ label: hex, textEdit: { range: hexRangeFor(textDocument.uri, range), newText: hex } }];
  },
  "textDocument/codeAction": ({ textDocument, range, context }) => {
    if (!isEnabled(textDocument.uri) || !kindAllowed(context?.only, COPY_KIND)) return [];
    const actions = [];
    const seen = new Set();
    for (const c of colorsFor(textDocument.uri)) {
      if (!overlaps(c.range, range)) continue;
      for (const text of Object.values(formats(c.rgba))) {
        if (seen.has(text)) continue;
        seen.add(text);
        actions.push({
          title: `Copy ${text}`,
          kind: COPY_KIND,
          command: { title: `Copy ${text}`, command: COPY_COMMAND, arguments: [text] },
        });
      }
    }
    return actions;
  },
  "workspace/executeCommand": async ({ command, arguments: args }) => {
    if (command !== COPY_COMMAND || typeof args?.[0] !== "string") return null;
    if (!(await copyToClipboard(args[0]))) {
      send({
        method: "window/showMessage",
        params: {
          type: 1,
          message: "Hexes: couldn't copy. No clipboard tool found (pbcopy, wl-copy, xclip, xsel or clip).",
        },
      });
    }
    return null;
  },
  "textDocument/hover": ({ textDocument, position }) => {
    if (!isEnabled(textDocument.uri)) return null;
    const hit = colorsFor(textDocument.uri).find((c) => contains(c.range, position));
    if (!hit) return null;
    return { contents: { kind: "markdown", value: hoverMarkdown(hit) }, range: hit.range };
  },
};

const notifications = {
  initialized: () => pullConfiguration(),
  "workspace/didChangeConfiguration": ({ settings }) => {
    // Zed pushes the new settings and also answers a pull; use whichever has them.
    if (settings && typeof settings === "object" && Object.keys(settings).length) applySettings(settings);
    pullConfiguration();
  },
  "textDocument/didOpen": ({ textDocument }) => setText(textDocument.uri, textDocument.text),
  "textDocument/didChange": ({ textDocument, contentChanges }) => {
    const last = contentChanges[contentChanges.length - 1];
    if (last && !last.range) setText(textDocument.uri, last.text);
  },
  "textDocument/didClose": ({ textDocument }) => {
    documents.delete(textDocument.uri);
    colorCache.delete(textDocument.uri);
  },
  exit: () => process.exit(shuttingDown ? 0 : 1),
};

function handle(msg) {
  if (msg.method === undefined && msg.id !== undefined) {
    // Response to one of our requests.
    const resolve = pending.get(msg.id);
    pending.delete(msg.id);
    resolve?.(msg.error ? null : msg.result);
    return;
  }
  const isRequest = msg.id !== undefined && msg.method !== undefined;
  if (isRequest) {
    const fn = requests[msg.method];
    if (!fn) {
      send({ id: msg.id, error: { code: -32601, message: `Unhandled method ${msg.method}` } });
      return;
    }
    const fail = (err) => send({ id: msg.id, error: { code: -32603, message: String(err?.stack ?? err) } });
    try {
      const result = fn(msg.params ?? {});
      if (result instanceof Promise) result.then((r) => send({ id: msg.id, result: r }), fail);
      else send({ id: msg.id, result });
    } catch (err) {
      fail(err);
    }
  } else if (msg.method) {
    try {
      notifications[msg.method]?.(msg.params ?? {});
    } catch (err) {
      process.stderr.write(`hexes: ${msg.method} failed: ${err?.stack ?? err}\n`);
    }
  }
}

// Content-Length framed message reader (lengths are in bytes, not chars).
let buffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd === -1) return;
    const header = buffer.subarray(0, headerEnd).toString("ascii");
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      buffer = buffer.subarray(headerEnd + 4);
      continue;
    }
    const start = headerEnd + 4;
    const end = start + Number(match[1]);
    if (buffer.length < end) return;
    const body = buffer.subarray(start, end).toString("utf8");
    buffer = buffer.subarray(end);
    try {
      handle(JSON.parse(body));
    } catch (err) {
      process.stderr.write(`hexes: bad message: ${err}\n`);
    }
  }
});
process.stdin.on("end", () => process.exit(0));
