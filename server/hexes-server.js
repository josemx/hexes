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

// ---------------------------------------------------------------------------
// Hover card
// ---------------------------------------------------------------------------

function swatchSvg({ r, g, b, a }) {
  const fill = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
  const checker = a < 1
    ? `<defs><pattern id="c" width="12" height="12" patternUnits="userSpaceOnUse">` +
      `<rect width="12" height="12" fill="#ffffff"/>` +
      `<rect width="6" height="6" fill="#c8c8c8"/>` +
      `<rect x="6" y="6" width="6" height="6" fill="#c8c8c8"/></pattern></defs>` +
      `<rect x="1" y="1" width="46" height="46" rx="6" fill="url(#c)"/>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48">` +
    checker +
    `<rect x="1" y="1" width="46" height="46" rx="6" fill="${fill}" fill-opacity="${round(a, 3)}"/>` +
    `<rect x="1" y="1" width="46" height="46" rx="6" fill="none" stroke="#808080" stroke-opacity="0.7" stroke-width="2"/>` +
    `</svg>`
  );
}

function hoverMarkdown(color) {
  const { r, g, b, a } = color.rgba;
  const { h, s, l } = toHsl(color.rgba);
  const svg = Buffer.from(swatchSvg(color.rgba)).toString("base64");
  const alpha = a < 1 ? ` / ${round(a * 100)}%` : "";
  return [
    `![${color.hex}](data:image/svg+xml;base64,${svg})`,
    "",
    `\`${color.hex}\``,
    "",
    `\`rgb(${r} ${g} ${b}${alpha})\` · \`hsl(${h} ${s}% ${l}%${alpha})\``,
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
    try {
      send({ id: msg.id, result: fn(msg.params ?? {}) });
    } catch (err) {
      send({ id: msg.id, error: { code: -32603, message: String(err?.stack ?? err) } });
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
