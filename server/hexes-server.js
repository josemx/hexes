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

// Characters that end a class-like token (`hover:bg-[#fff]/50` is one token).
const TOKEN_BREAK = /[\s"'`=<>{}(),;]/;

/** Is the hex at [start, end) inside a Tailwind arbitrary value, such as
 * `bg-[#fff]`, `[color:#fff]` or `shadow-[0_0_2px_#fff]`? That is: within one
 * class-like token, after an unclosed "[" and before its "]". */
function inArbitraryValue(text, start, end) {
  let i = start - 1;
  while (i >= 0 && !TOKEN_BREAK.test(text[i])) i--;
  const head = text.slice(i + 1, start);
  if (head.lastIndexOf("[") <= head.lastIndexOf("]")) return false;
  for (let j = end; j < text.length && !TOKEN_BREAK.test(text[j]); j++) {
    if (text[j] === "]") return true;
  }
  return false;
}

function findColors(text) {
  const out = [];
  const lines = text.split(/\r\n|\r|\n/);
  for (let line = 0; line < lines.length; line++) {
    HEX_RE.lastIndex = 0;
    let m;
    // JS string indices are UTF-16 code units, which is LSP's default encoding.
    while ((m = HEX_RE.exec(lines[line])) !== null) {
      const end = m.index + m[0].length;
      out.push({
        hex: m[0],
        rgba: parseHex(m[0]),
        range: {
          start: { line, character: m.index },
          end: { line, character: end },
        },
        arbitraryValue: inArbitraryValue(lines[line], m.index, end),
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
// Which range we report for each color. Zed draws its square at the start of
// that range, or fills/outlines the range itself in background/border mode:
//   "back"  - empty range at the end of the hex (square after it)
//   "front" - the whole hex (square before it; whole hex filled/outlined)
//   "hash"  - only the "#" (just the "#" filled/outlined; for background/border)
const POSITIONS = ["back", "front", "hash"];
let swatchPosition = "back";
// "auto" follows the OS light/dark setting; "light"/"dark" force it.
let appearanceSetting = "auto";
// Zed's built-in servers that already draw squares; Hexes leaves those to them.
const DEFER_TARGETS = ["css", "tailwind"];
let deferTo = new Set(DEFER_TARGETS);

function applySettings(raw) {
  if (!raw || typeof raw !== "object") return;
  const s = raw.hexes && typeof raw.hexes === "object" ? raw.hexes : raw;
  include = compilePatterns(s.include);
  if (include && include.length === 0) include = null;
  exclude = compilePatterns(s.exclude) ?? [];
  swatchPosition = POSITIONS.includes(s.swatchPosition) ? s.swatchPosition : "back";
  appearanceSetting = ["light", "dark"].includes(s.appearance) ? s.appearance : "auto";
  deferTo = new Set(Array.isArray(s.deferTo) ? s.deferTo.filter((t) => DEFER_TARGETS.includes(t)) : DEFER_TARGETS);
  enabledCache.clear();
  tailwindCache.clear();
}

// ---------------------------------------------------------------------------
// Leaving squares to Zed's built-in color servers
// ---------------------------------------------------------------------------
//
// Zed ships two servers that already report colors, so Hexes would draw a
// second square next to theirs:
// - "css": Zed's CSS server (vscode-css-language-server) runs for the CSS
//   language only and colors every color value in the file.
// - "tailwind": Zed's Tailwind server runs in these languages by default and,
//   in Tailwind projects, colors class names, including arbitrary values like
//   `bg-[#ff0000]`. Plain hex values elsewhere in those files aren't colored.
// Only the squares are left out; hover and Copy still work everywhere.
// Language ids are fixed by `language_ids` in extension.toml.

const CSS_SERVER_LANGUAGES = new Set(["css"]);
const TAILWIND_SERVER_LANGUAGES = new Set([
  "astro", "css", "erb", "heex", "html", "javascript", "php", "svelte", "typescript", "typescriptreact", "vue",
]);
const TAILWIND_CONFIGS = ["js", "cjs", "mjs", "ts", "cts", "mts"].map((e) => `tailwind.config.${e}`);
const tailwindCache = new Map(); // directory -> boolean

/** Does this directory have a Tailwind config, or a package.json depending on Tailwind? */
function dirUsesTailwind(dir) {
  const fs = require("fs"), path = require("path");
  if (TAILWIND_CONFIGS.some((f) => fs.existsSync(path.join(dir, f)))) return true;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
    return Object.keys(deps).some((d) => d === "tailwindcss" || d.startsWith("@tailwindcss/"));
  } catch {
    return false;
  }
}

/** Is the file in a Tailwind project? Checks its folder and every parent, like
 * the Tailwind server does, so monorepos work. */
function usesTailwind(uri) {
  if (!uri.startsWith("file:")) return false;
  const path = require("path");
  const checked = [];
  let dir = path.dirname(uriPath(uri));
  let result = false;
  for (;;) {
    if (tailwindCache.has(dir)) {
      result = tailwindCache.get(dir);
      break;
    }
    checked.push(dir);
    if (dirUsesTailwind(dir)) {
      result = true;
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  for (const d of checked) tailwindCache.set(d, result);
  return result;
}

/** The colors Hexes should draw squares for; built-in servers handle the rest. */
function colorsToDraw(uri) {
  const lang = languageIds.get(uri);
  if (deferTo.has("css") && CSS_SERVER_LANGUAGES.has(lang)) return [];
  const colors = colorsFor(uri);
  if (deferTo.has("tailwind") && TAILWIND_SERVER_LANGUAGES.has(lang) && colors.some((c) => c.arbitraryValue) && usesTailwind(uri)) {
    return colors.filter((c) => !c.arbitraryValue);
  }
  return colors;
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
const languageIds = new Map(); // uri -> LSP language id from didOpen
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
const inFlight = new Set(); // replies of async handlers not yet sent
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

// ---------------------------------------------------------------------------
// Light/dark visibility for "hash" mode
// ---------------------------------------------------------------------------
//
// The server isn't told Zed's theme, and Zed paints exactly the color we send.
// In "hash" mode the color only marks the "#" (hover and copy use the real
// value), so colors that would vanish against the editor background get
// nudged toward white (dark themes) or black (light themes) just enough to
// stay visible.

let osAppearance = { value: "dark", checkedAt: 0 };

function readOsAppearance() {
  return new Promise((resolve) => {
    const { execFile } = require("child_process");
    if (process.platform === "darwin") {
      // Prints "Dark" in dark mode; exits non-zero in light mode.
      execFile("defaults", ["read", "-g", "AppleInterfaceStyle"], (err, out) =>
        resolve(!err && /dark/i.test(out) ? "dark" : "light"));
    } else if (process.platform === "linux") {
      execFile("gsettings", ["get", "org.gnome.desktop.interface", "color-scheme"], (err, out) =>
        resolve(err ? "dark" : /dark/i.test(out) ? "dark" : "light"));
    } else if (process.platform === "win32") {
      execFile("reg", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "/v", "AppsUseLightTheme"], (err, out) =>
        resolve(!err && /0x1\b/.test(out) ? "light" : "dark"));
    } else resolve("dark");
  });
}

async function currentAppearance() {
  if (appearanceSetting !== "auto") return appearanceSetting;
  if (Date.now() - osAppearance.checkedAt > 5000) {
    osAppearance = { value: await readOsAppearance(), checkedAt: Date.now() };
  }
  return osAppearance.value;
}

// Typical editor backgrounds; most themes are close to one of these.
const THEME_BG = { dark: { r: 24, g: 24, b: 27 }, light: { r: 250, g: 250, b: 250 } };
const MIN_CONTRAST = 2;
const MIN_ALPHA = 0.6;

function luminance({ r, g, b }) {
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The color as it should be painted to stay visible on this appearance. */
function visibleOn(appearance, rgba) {
  const bg = THEME_BG[appearance];
  const target = appearance === "dark" ? 255 : 0;
  let out = { ...rgba };
  for (let t = 0.05; t <= 1 && contrast(out, bg) < MIN_CONTRAST; t += 0.05) {
    const mix = (c) => Math.round(c + (target - c) * t);
    out = { r: mix(rgba.r), g: mix(rgba.g), b: mix(rgba.b), a: rgba.a };
  }
  return { ...out, a: Math.max(rgba.a, MIN_ALPHA) };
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
      serverInfo: { name: "hexes", version: "0.5.0" },
    };
  },
  shutdown: () => {
    shuttingDown = true;
    return null;
  },
  "textDocument/documentColor": async ({ textDocument }) => {
    if (!isEnabled(textDocument.uri)) return [];
    const appearance = swatchPosition === "hash" ? await currentAppearance() : null;
    return colorsToDraw(textDocument.uri).map(({ range, rgba }) => {
      const { start, end } = range;
      const c = appearance ? visibleOn(appearance, rgba) : rgba;
      return {
        range:
          swatchPosition === "back" ? { start: end, end }
          : swatchPosition === "hash" ? { start, end: { line: start.line, character: start.character + 1 } }
          : range,
        color: { red: c.r / 255, green: c.g / 255, blue: c.b / 255, alpha: c.a },
      };
    });
  },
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
  "textDocument/didOpen": ({ textDocument }) => {
    languageIds.set(textDocument.uri, textDocument.languageId);
    setText(textDocument.uri, textDocument.text);
  },
  "textDocument/didChange": ({ textDocument, contentChanges }) => {
    const last = contentChanges[contentChanges.length - 1];
    if (last && !last.range) setText(textDocument.uri, last.text);
  },
  "textDocument/didClose": ({ textDocument }) => {
    documents.delete(textDocument.uri);
    languageIds.delete(textDocument.uri);
    colorCache.delete(textDocument.uri);
  },
  // Finish replies still being computed (async handlers) before exiting.
  exit: () => Promise.allSettled(inFlight).then(() => process.exit(shuttingDown ? 0 : 1)),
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
      if (result instanceof Promise) {
        const reply = result.then((r) => send({ id: msg.id, result: r }), fail);
        inFlight.add(reply);
        reply.finally(() => inFlight.delete(reply));
      } else {
        send({ id: msg.id, result });
      }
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
