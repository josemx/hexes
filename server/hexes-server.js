#!/usr/bin/env node
// Hexes language server: finds hex color strings (#rgb, #rgba, #rrggbb,
// #rrggbbaa) and reports them to the editor as document colors (inline
// swatches), hover cards and copy actions.
// No dependencies: speaks JSON-RPC over stdio directly.
// Every default lives in defaults.json next to this file; the user's
// `lsp.hexes.settings` is merged over it (see "Configuration" below).
"use strict";

// ---------------------------------------------------------------------------
// Color parsing
// ---------------------------------------------------------------------------

// `#` not preceded by a word char or `&` (skips HTML entities like &#123; and
// things like `foo#bar`), followed by one of the configured numbers of hex
// digits (`hexLengths`), not followed by another word char.
function buildHexRe(lengths) {
  const alts = [...new Set(lengths)].sort((a, b) => b - a).map((n) => `[0-9a-fA-F]{${n}}`);
  return new RegExp(`(?<![\\w&#])#(?:${alts.join("|")})(?![\\w-])`, "g");
}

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
    const hexRe = derived.hexRe;
    hexRe.lastIndex = 0;
    let m;
    // JS string indices are UTF-16 code units, which is LSP's default encoding.
    while ((m = hexRe.exec(lines[line])) !== null) {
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

/** Every text form of a color. `config.formats` picks which ones the hover
 * card and the copy actions show, and in what order. */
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
// a 4px right margin (`mr_1`). The bar (`hover.swatchWidth`) is wider than the
// text lines below it so it sets the popup width, and starts 4px in so both
// sides look even.
const SWATCH_INSET = 4;

function swatchSvg({ r, g, b, a }, overlay = "") {
  const { swatchWidth: width, swatchHeight: height } = config.hover;
  const fill = `#${toHex2(r)}${toHex2(g)}${toHex2(b)}`;
  const radius = Math.min(6, height / 4);
  const box = `x="${SWATCH_INSET + 0.5}" y="0.5" width="${width - 1}" height="${height - 1}" rx="${radius}"`;
  const checker = a < 1
    ? `<defs><pattern id="c" width="16" height="16" patternUnits="userSpaceOnUse">` +
      `<rect width="16" height="16" fill="#ffffff"/>` +
      `<rect width="8" height="8" fill="#c8c8c8"/>` +
      `<rect x="8" y="8" width="8" height="8" fill="#c8c8c8"/></pattern></defs>` +
      `<rect ${box} fill="url(#c)"/>`
    : "";
  const total = SWATCH_INSET + width;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="${height}" viewBox="0 0 ${total} ${height}">` +
    checker +
    `<rect ${box} fill="${fill}" fill-opacity="${round(a, 3)}"/>` +
    `<rect ${box} fill="none" stroke="#808080" stroke-opacity="0.7" stroke-width="1"/>` +
    overlay +
    `</svg>`
  );
}

const IS_MAC = process.platform === "darwin";
const COPY_HINT = IS_MAC ? "⌘." : "Ctrl+.";

/** Black or white, whichever reads better on the swatch. Translucent colors
 * are composited over the light checkerboard first. */
function inkFor({ r, g, b, a }) {
  const mix = (c) => c * a + 228 * (1 - a);
  return luminance({ r: mix(r), g: mix(g), b: mix(b) }) > 0.18 ? "#000000" : "#ffffff";
}

/** A bold "⌘." drawn as shapes in the bar's bottom-right corner. It's drawn
 * rather than written so it doesn't depend on fonts. */
function commandGlyph(rgba) {
  const { swatchWidth: width, swatchHeight: height } = config.hover;
  const size = Math.min(16, height - 12);
  const scale = size / 24; // the ⌘ path is on a 24×24 grid
  const x = SWATCH_INSET + width - size - 16;
  const y = height - size - 6;
  const ink = inkFor(rgba);
  return (
    `<g transform="translate(${x} ${y}) scale(${round(scale, 4)})" fill="none" stroke="${ink}" ` +
    `stroke-width="3" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M15 6v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3"/></g>` +
    `<circle cx="${x + size + 4}" cy="${y + size - 2}" r="2" fill="${ink}"/>`
  );
}

/** The hover card's markdown, or null when the settings leave nothing to show. */
function hoverMarkdown(color) {
  const f = formats(color.rgba);
  const values = config.formats.map((name) => `\`${f[name]}\``);
  const hint = config.hover.copyHint && values.length > 0;
  // On macOS the hint is a ⌘. in the bar, when the bar has room for it.
  // Otherwise it's a line of text under the formats.
  const { swatch, swatchWidth, swatchHeight } = config.hover;
  const inBar = hint && swatch && IS_MAC && swatchHeight >= 24 && swatchWidth >= 64;

  const blocks = [];
  if (swatch) {
    const svg = swatchSvg(color.rgba, inBar ? commandGlyph(color.rgba) : "");
    blocks.push(`![${f.hex}](data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")})`);
  }
  if (values.length) {
    // One value per row. Markdown tables need a header row, which Zed shades,
    // so it's left empty and shrinks to a thin strip.
    blocks.push(["| |", "|:--|", ...values.map((v) => `| ${v} |`)].join("\n"));
  }
  if (hint && !inBar) blocks.push(`**${COPY_HINT}** *to copy*`);
  return blocks.length ? blocks.join("\n\n") : null;
}

const before = (p, q) => p.line < q.line || (p.line === q.line && p.character < q.character);
const contains = (range, pos) => !before(pos, range.start) && !before(range.end, pos);

// ---------------------------------------------------------------------------
// File patterns (`include`, `exclude`)
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
//
// defaults.json (next to this file) holds every default. The user's
// `lsp.hexes.settings` is merged over it:
// - objects merge key by key, so you only set what you want to change;
// - any other value you set (string, number, boolean or a whole list)
//   replaces the default; `null` means "use the default";
// - an invalid value or unknown key falls back to the default, and Zed shows
//   a warning naming it.
// The effective settings are written to the language server log.

const DEFAULTS = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "defaults.json"), "utf8"));

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

const oneOf = (...values) => (v) => (values.includes(v) ? null : `expected one of ${values.map((x) => JSON.stringify(x)).join(", ")}`);
const bool = (v) => (typeof v === "boolean" ? null : "expected true or false");
const number = (min, max) => (v) =>
  typeof v === "number" && v >= min && v <= max ? null : `expected a number from ${min} to ${max}`;
const stringList = (v) =>
  Array.isArray(v) && v.every((x) => typeof x === "string") ? null : "expected a list of strings";
const subsetOf = (allowed, { nonEmpty = false } = {}) => (v) =>
  Array.isArray(v) && v.every((x) => allowed.includes(x)) && (!nonEmpty || v.length > 0)
    ? null
    : `expected a ${nonEmpty ? "non-empty " : ""}list of ${allowed.map((x) => JSON.stringify(x)).join(", ")}`;
const hexColor = (v) => (typeof v === "string" && HEX_COLOR.test(v) ? null : 'expected a color like "#1e1e1e"');

// One validator per setting, by dotted path. Every key in defaults.json has one.
const VALIDATORS = {
  swatchPosition: oneOf("back", "front", "hash"),
  appearance: oneOf("auto", "light", "dark"),
  include: stringList,
  exclude: stringList,
  hexLengths: subsetOf([3, 4, 6, 8], { nonEmpty: true }),
  formats: subsetOf(["hex", "rgb", "hsl"]),
  "hover.swatch": bool,
  "hover.swatchWidth": number(8, 2000),
  "hover.swatchHeight": number(4, 400),
  "hover.copyHint": bool,
  "hashMode.adjustForTheme": bool,
  "hashMode.minContrast": number(1, 21),
  "hashMode.minAlpha": number(0, 1),
  "hashMode.darkBackground": hexColor,
  "hashMode.lightBackground": hexColor,
  "builtinServers.css.enabled": bool,
  "builtinServers.css.languages": stringList,
  "builtinServers.tailwind.enabled": bool,
  "builtinServers.tailwind.languages": stringList,
  "builtinServers.tailwind.configFiles": stringList,
  "builtinServers.tailwind.packages": stringList,
  clipboardCommand: stringList,
};

// Settings from earlier versions, with what replaced them.
const RENAMED = {
  deferTo: "deferTo was replaced by builtinServers.css.enabled and builtinServers.tailwind.enabled",
};

/** Merge `user` over `defaults`, validating every value; problems go to `warnings`. */
function mergeSettings(defaults, user, prefix, warnings) {
  const out = {};
  for (const [key, def] of Object.entries(defaults)) {
    const path = prefix + key;
    const value = user[key];
    if (isObject(def)) {
      if (value != null && !isObject(value)) warnings.push(`${path}: expected an object; using the defaults`);
      out[key] = mergeSettings(def, isObject(value) ? value : {}, path + ".", warnings);
    } else if (value == null) {
      out[key] = def;
    } else {
      const problem = VALIDATORS[path](value);
      if (problem) warnings.push(`${path}: ${problem}; using the default ${JSON.stringify(def)}`);
      out[key] = problem ? def : value;
    }
  }
  for (const key of Object.keys(user)) {
    if (!(key in defaults)) warnings.push(RENAMED[prefix + key] ?? `${prefix + key}: unknown setting, ignored`);
  }
  return out;
}

let config; // DEFAULTS with the user's settings merged over it
let derived; // values computed from `config`

/** Is a package name matched by a `packages` entry (exact, or "prefix*")? */
const packageMatcher = (pattern) =>
  pattern.endsWith("*") ? (name) => name.startsWith(pattern.slice(0, -1)) : (name) => name === pattern;

function setConfig(next) {
  config = next;
  const tw = config.builtinServers.tailwind;
  derived = {
    include: config.include.length ? compilePatterns(config.include) : null, // null = every file
    exclude: compilePatterns(config.exclude),
    hexRe: buildHexRe(config.hexLengths),
    cssLanguages: new Set(config.builtinServers.css.languages),
    tailwindLanguages: new Set(tw.languages),
    tailwindPackages: tw.packages.map(packageMatcher),
    background: { dark: parseHex(config.hashMode.darkBackground), light: parseHex(config.hashMode.lightBackground) },
  };
  enabledCache.clear();
  tailwindCache.clear();
  colorCache.clear(); // hexLengths may have changed what counts as a color
}

let lastWarnings = "";
let lastLogged = "";

function applySettings(raw) {
  if (!isObject(raw)) return;
  const user = isObject(raw.hexes) ? raw.hexes : raw;
  const warnings = [];
  setConfig(mergeSettings(DEFAULTS, user, "", warnings));

  const warningText = warnings.join("\n");
  if (warningText && warningText !== lastWarnings) {
    send({ method: "window/showMessage", params: { type: 2, message: `Hexes settings:\n${warningText}` } });
  }
  lastWarnings = warningText;
  const effective = JSON.stringify(config, null, 2);
  if (effective !== lastLogged) {
    send({ method: "window/logMessage", params: { type: 3, message: `Hexes effective settings:\n${effective}` } });
  }
  lastLogged = effective;
}

// ---------------------------------------------------------------------------
// Leaving squares to Zed's built-in color servers
// ---------------------------------------------------------------------------
//
// Zed ships two servers that already report colors, so Hexes would draw a
// second square next to theirs:
// - builtinServers.css: Zed's CSS server (vscode-css-language-server) runs for
//   the CSS language only and colors every color value in the file.
// - builtinServers.tailwind: Zed's Tailwind server runs in its languages by
//   default and, in Tailwind projects, colors class names, including arbitrary
//   values like `bg-[#ff0000]`. Plain hex values elsewhere aren't colored.
// Only the squares are left out; hover and Copy still work everywhere.
// extension.toml's `language_ids` sends Zed's own language names as ids, so
// the `languages` lists use the names shown in Zed's status bar.

const tailwindCache = new Map(); // directory -> boolean

/** Does this directory have a Tailwind config file, or a package.json that
 * depends on a Tailwind package (`builtinServers.tailwind.configFiles`/`packages`)? */
function dirUsesTailwind(dir) {
  const fs = require("fs"), path = require("path");
  if (config.builtinServers.tailwind.configFiles.some((f) => fs.existsSync(path.join(dir, f)))) return true;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
    return Object.keys(deps).some((d) => derived.tailwindPackages.some((matches) => matches(d)));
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
  const { css, tailwind } = config.builtinServers;
  if (css.enabled && derived.cssLanguages.has(lang)) return [];
  const colors = colorsFor(uri);
  if (tailwind.enabled && derived.tailwindLanguages.has(lang) && colors.some((c) => c.arbitraryValue) && usesTailwind(uri)) {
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
    const { include, exclude } = derived;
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

setConfig(mergeSettings(DEFAULTS, {}, "", [])); // defaults until the editor sends settings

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

// Used when `clipboardCommand` is empty; tried in order.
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
  const tools = config.clipboardCommand.length ? [config.clipboardCommand] : CLIPBOARD_TOOLS;
  for (const tool of tools) if (await tryClipboardTool(tool, text)) return true;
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
  if (config.appearance !== "auto") return config.appearance;
  if (Date.now() - osAppearance.checkedAt > 5000) {
    osAppearance = { value: await readOsAppearance(), checkedAt: Date.now() };
  }
  return osAppearance.value;
}


function luminance({ r, g, b }) {
  const lin = (c) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The color as it should be painted to stay visible on this appearance's
 * background (`hashMode.darkBackground`/`lightBackground`). */
function visibleOn(appearance, rgba) {
  const { minContrast, minAlpha } = config.hashMode;
  const bg = derived.background[appearance];
  const target = appearance === "dark" ? 255 : 0;
  let out = { ...rgba };
  for (let t = 0.05; t <= 1 && contrast(out, bg) < minContrast; t += 0.05) {
    const mix = (c) => Math.round(c + (target - c) * t);
    out = { r: mix(rgba.r), g: mix(rgba.g), b: mix(rgba.b), a: rgba.a };
  }
  return { ...out, a: Math.max(rgba.a, minAlpha) };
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
    applySettings(params.initializationOptions ?? {}); // also logs the effective settings
    return {
      capabilities: {
        textDocumentSync: { openClose: true, change: 1 /* Full */ },
        colorProvider: true,
        hoverProvider: true,
        codeActionProvider: { codeActionKinds: [COPY_KIND] },
        executeCommandProvider: { commands: [COPY_COMMAND] },
      },
      serverInfo: { name: "hexes", version: "0.7.0" },
    };
  },
  shutdown: () => {
    shuttingDown = true;
    return null;
  },
  "textDocument/documentColor": async ({ textDocument }) => {
    if (!isEnabled(textDocument.uri)) return [];
    const position = config.swatchPosition;
    const appearance = position === "hash" && config.hashMode.adjustForTheme ? await currentAppearance() : null;
    return colorsToDraw(textDocument.uri).map(({ range, rgba }) => {
      const { start, end } = range;
      const c = appearance ? visibleOn(appearance, rgba) : rgba;
      return {
        range:
          position === "back" ? { start: end, end }
          : position === "hash" ? { start, end: { line: start.line, character: start.character + 1 } }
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
      const f = formats(c.rgba);
      for (const text of config.formats.map((name) => f[name])) {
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
          message: config.clipboardCommand.length
            ? `Hexes: couldn't copy with clipboardCommand ${JSON.stringify(config.clipboardCommand)}.`
            : "Hexes: couldn't copy. No clipboard tool found (pbcopy, wl-copy, xclip, xsel or clip).",
        },
      });
    }
    return null;
  },
  "textDocument/hover": ({ textDocument, position }) => {
    if (!isEnabled(textDocument.uri)) return null;
    const hit = colorsFor(textDocument.uri).find((c) => contains(c.range, position));
    const value = hit && hoverMarkdown(hit);
    return value ? { contents: { kind: "markdown", value }, range: hit.range } : null;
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
