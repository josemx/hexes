# Hexes

A [Zed](https://zed.dev) extension that marks hex color strings in your code, shows a large swatch when you hover them, and lets you copy them as hex, `rgb()` or `hsl()`.

- **In the editor:** a small square next to each color, or a fill or outline around the color or just its `#`.
- **On hover:** a full-width bar of the color with its hex, `rgb()` and `hsl()` values.
- **Copy:** **⌘.** on a color → *Copy #ff0000*, *Copy rgb(255 0 0)* or *Copy hsl(0 100% 50%)*.
- **Works in 159 languages**, and you can add more file types through settings.

## Contents

- [Supported color formats](#supported-color-formats)
- [Install](#install)
- [Quick start](#quick-start)
- [All options](#all-options)
  - [Complete config (copy and paste)](#complete-config-copy-and-paste)
  - [`lsp_document_colors`: how Zed draws colors](#lsp_document_colors-how-zed-draws-colors)
  - [Hexes settings](#hexes-settings)
- [Copying colors](#copying-colors)
- [The hover popup](#the-hover-popup)
- [Light and dark themes (hash mode)](#light-and-dark-themes-hash-mode)
- [Choosing file types](#choosing-file-types)
- [Zed's built-in color servers](#zeds-built-in-color-servers)
- [Limitations](#limitations)
- [Troubleshooting](#troubleshooting)
- [How it works](#how-it-works)
- [Development](#development)

## Supported color formats

| Form | Example | Notes |
|---|---|---|
| `#rgb` | `#f00` | |
| `#rgba` | `#f008` | Alpha last, as in CSS |
| `#rrggbb` | `#ff0000` | |
| `#rrggbbaa` | `#ff000080` | Alpha last, as in CSS |

Not treated as colors: HTML entities (`&#123;`), text glued to a word (`foo#abc`, `2px_#fff`), `##fff`, 5- or 7-digit values, and tmux format codes like `#I` or `#{pane_id}`.

`rgb()`, `hsl()` and named colors (`red`) aren't detected; Hexes only finds hex colors. Issue references such as `#123` in a commit message do count as colors.

## Install

Hexes is a dev extension: you install it from this folder.

1. Install Rust with **rustup**. Zed compiles extensions to WebAssembly and needs a rustup toolchain; Homebrew's `rust` doesn't work.
   ```sh
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
   Quit and reopen Zed (`⌘Q`) afterwards so it can find `rustc`.
2. In Zed, open the command palette (`⌘⇧P`), run **`zed: install dev extension`**, and pick this folder.
3. Open any file containing `#ff0000`.

You don't need to install Node: the language server runs on the Node that comes with Zed.

## Quick start

All settings go in Zed's `settings.json` (`zed: open settings`).

**Default:** with nothing configured, you get a small square after each color.

**Square before the color:**
```jsonc
"lsp": { "hexes": { "settings": { "swatchPosition": "front" } } }
```

**Minimal look:** color only the `#`.
```jsonc
"lsp_document_colors": "border",   // or "background" for a filled box
"lsp": { "hexes": { "settings": { "swatchPosition": "hash" } } }
```

**Tint the whole color string:**
```jsonc
"lsp_document_colors": "background",
"lsp": { "hexes": { "settings": { "swatchPosition": "front" } } }
```

**Skip minified and generated files:**
```jsonc
"lsp": { "hexes": { "settings": { "exclude": ["*.min.*", "**/node_modules/**", "**/dist/**"] } } }
```

**tmux config files with any name** (keeps tmux syntax highlighting):
```jsonc
"file_types": { "tmux": ["**/tmux/*.conf"] }
```

## All options

### Complete config (copy and paste)

Every setting at its default, with the values it accepts. Paste it into `settings.json` (`zed: open settings`, or `.zed/settings.json` for one project) and change what you need. Settings you leave out keep their defaults, so you can also paste just the parts you change.

```jsonc
{
  // How Zed draws every color that any language server reports: Hexes, Zed's
  // CSS and Tailwind servers, and other extensions. Editor-wide: it can't be
  // set per language or per server. See "lsp_document_colors" below.
  //   "inlay"      a small square next to the color (default)
  //   "background" the color filled in behind the text
  //   "border"     an outline in the color around the text
  //   "none"       nothing drawn (Hexes' hover and Copy still work)
  "lsp_document_colors": "inlay",

  "lsp": {
    "hexes": {
      "settings": {
        // Which part of each color Zed marks:
        //   "back"   square after the color ("inlay" mode only)
        //   "front"  square before the color; whole color filled/outlined
        //   "hash"   only the "#" filled/outlined ("background"/"border" modes)
        "swatchPosition": "back",

        // Light/dark for hash mode's visibility adjustment:
        //   "auto" (follow the OS setting) | "light" | "dark"
        "appearance": "auto",

        // File patterns: *, **, ?, [abc], [!abc], {a,b}; ~/ for home.
        // No "/" matches the file name, with "/" the path.
        // include: when not empty, ONLY matching files get colors.
        // exclude: matching files get nothing, e.g. ["*.min.*", "**/node_modules/**"].
        "include": [],
        "exclude": [],

        // Hex lengths that count as colors: any non-empty subset of 3, 4, 6, 8.
        // [6, 8] ignores short ones such as #fff and issue numbers like #123.
        "hexLengths": [3, 4, 6, 8],

        // Formats in the hover and in the ⌘. Copy actions, in this order:
        // any subset of "hex", "rgb", "hsl". [] hides them and removes Copy.
        "formats": ["hex", "rgb", "hsl"],

        // The hover popup.
        "hover": {
          "swatch": true,      // show the color bar: true | false
          "swatchWidth": 240,  // bar width in px: 8 to 2000
          "swatchHeight": 40,  // bar height in px: 4 to 400
          "copyHint": true     // show the "⌘. to copy" line: true | false
        },

        // Visibility in "hash" position: colors that would disappear against the
        // editor background are nudged toward white (dark) or black (light).
        "hashMode": {
          "adjustForTheme": true,       // true | false (false = exact colors)
          "minContrast": 2,             // contrast ratio to reach: 1 to 21
          "minAlpha": 0.6,              // lowest opacity drawn: 0 to 1 (0 = real alpha)
          "darkBackground": "#18181b",  // your dark theme's background: "#rgb" | "#rrggbb"
          "lightBackground": "#fafafa"  // your light theme's background: "#rgb" | "#rrggbb"
        },

        // Leave squares to Zed's own color servers (hover and Copy stay on).
        // Languages use Zed's names, exactly as shown in the status bar.
        "builtinServers": {
          "css": {
            "enabled": true,       // true | false
            "languages": ["CSS"]   // where the CSS server colors every color
          },
          "tailwind": {
            "enabled": true,       // true | false
            // Where the Tailwind server runs:
            "languages": [
              "Astro", "CSS", "ERB", "HEEx", "HTML", "HTML+ERB",
              "JavaScript", "PHP", "Svelte", "TSX", "TypeScript", "Vue.js"
            ],
            // A folder (or any parent) with one of these is a Tailwind project:
            "configFiles": [
              "tailwind.config.js", "tailwind.config.cjs", "tailwind.config.mjs",
              "tailwind.config.ts", "tailwind.config.cts", "tailwind.config.mts"
            ],
            // ...or a package.json depending on one of these (trailing * = prefix):
            "packages": ["tailwindcss", "@tailwindcss/*"]
          }
        },

        // Command that Copy pipes the text into, e.g. ["xclip", "-selection", "clipboard"].
        // [] = automatic: pbcopy (macOS), clip (Windows), wl-copy/xclip/xsel (Linux).
        "clipboardCommand": []
      }
    }
  }
}
```

### `lsp_document_colors`: how Zed draws colors

This is **Zed's** setting, not Hexes'. Zed doesn't find colors itself. Language servers report "this range of text is this color" (the LSP `textDocument/documentColor` request), and `lsp_document_colors` decides how Zed draws every one of them.

- **Editor-wide.** It applies to every server that reports colors (Hexes, Zed's CSS and Tailwind servers, Color Highlight and others) in every language. It can't be set per language or per server.
- **Hexes can't change the drawing.** It only chooses *which range* it reports, which is what [`swatchPosition`](#how-swatchposition-and-lsp_document_colors-combine) does.
- **Changes apply when you save** `settings.json`.

| Value | What Zed draws for `color: #ff0000;` |
|---|---|
| `"inlay"` (default) | A small square in the color, inserted into the line at the start of the reported range: `color: ■#ff0000;` with `"front"`, `color: #ff0000■;` with `"back"`. It takes up space, so the text after it shifts. |
| `"background"` | The reported range filled with the color, with the text drawn on top in the theme's color. |
| `"border"` | An outline in the color around the reported range. The text is unchanged. |
| `"none"` | Nothing. Hover popups and Copy actions from Hexes still work. |

The text itself always keeps the theme's color: no mode can recolor characters. For the most minimal look, combine `"border"` or `"background"` with `"swatchPosition": "hash"`, which marks only the `#`.

### Hexes settings

Every built-in value lives in [`server/defaults.json`](server/defaults.json). The server reads it at startup and merges your `lsp.hexes.settings` over it, so **you control every value**:

- **Objects merge key by key.** Set only what you want to change. `{ "hover": { "swatchWidth": 320 } }` changes the width and keeps the other `hover` keys.
- **Anything else replaces the default**, including whole lists. `"formats": ["hex"]` means only hex, and `"builtinServers": { "tailwind": { "languages": ["HTML"] } }` means only HTML.
- **`null` means "use the default".**
- **Bad values never break anything.** A wrong type, an out-of-range number or an unknown key falls back to the default, and Zed shows one warning listing every problem.
- **You can always see what's in effect.** On start and after every settings change, the server writes the merged settings to its log: search the command palette for "language server logs" and pick `hexes`.

The [complete config](#complete-config-copy-and-paste) above shows every setting at its default with the values it accepts. The tables below explain each one in more detail.

#### General

| Setting | Values | Default | What it does |
|---|---|---|---|
| `swatchPosition` | `"back"`, `"front"`, `"hash"` | `"back"` | Which part of the color Zed marks. See [how it combines with `lsp_document_colors`](#how-swatchposition-and-lsp_document_colors-combine). |
| `appearance` | `"auto"`, `"light"`, `"dark"` | `"auto"` | Theme brightness for hash mode's visibility adjustment. `"auto"` follows the OS light/dark setting. |
| `include` | list of [patterns](#pattern-syntax-include-exclude) | `[]` | When not empty, **only** matching files get colors, hover and copy. `[]` covers every file. |
| `exclude` | list of patterns | `[]` | Matching files get nothing. Applied after `include`. |
| `hexLengths` | non-empty list of `3`, `4`, `6`, `8` | `[3, 4, 6, 8]` | Which hex lengths count as colors. `[6, 8]` ignores `#fff` and `#123`, which helps with issue numbers like `#123`. |
| `formats` | list of `"hex"`, `"rgb"`, `"hsl"` | `["hex", "rgb", "hsl"]` | Which formats the hover shows and the ⌘. menu offers, in that order. `[]` hides them and removes the Copy actions. |
| `clipboardCommand` | list of strings | `[]` | The command Copy runs, with the text on its stdin, such as `["xclip", "-selection", "clipboard"]`. `[]` picks `pbcopy`, `clip`, or the first of `wl-copy`, `xclip`, `xsel` that works. |

#### `hover`: the popup

| Setting | Values | Default | What it does |
|---|---|---|---|
| `hover.swatch` | `true`, `false` | `true` | Show the color bar. |
| `hover.swatchWidth` | 8 to 2000 | `240` | Bar width in pixels. Make it wider than the text lines so it fills the popup. |
| `hover.swatchHeight` | 4 to 400 | `40` | Bar height in pixels. |
| `hover.copyHint` | `true`, `false` | `true` | Show the "⌘. to copy" line. |

If `hover.swatch` is `false` and `formats` is `[]`, Hexes shows no popup at all.

#### `hashMode`: visibility in `"hash"` position

| Setting | Values | Default | What it does |
|---|---|---|---|
| `hashMode.adjustForTheme` | `true`, `false` | `true` | Nudge colors that would disappear against the background. `false` always draws the exact color. |
| `hashMode.minContrast` | 1 to 21 | `2` | Contrast ratio a color must reach against the background. Higher values nudge more colors, and further. |
| `hashMode.minAlpha` | 0 to 1 | `0.6` | Lowest opacity used for translucent colors. `0` keeps their real alpha. |
| `hashMode.darkBackground` | color like `"#1e1e1e"` | `"#18181b"` | Background assumed on dark themes. Set your theme's real editor background for the most accurate result, for example `"#0b0e14"` for Ayu Dark. |
| `hashMode.lightBackground` | color | `"#fafafa"` | Background assumed on light themes, for example `"#fcfcfc"` for Ayu Light. |

#### `builtinServers`: leaving squares to Zed's own servers

See [Zed's built-in color servers](#zeds-built-in-color-servers) for why these exist.

| Setting | Values | Default | What it does |
|---|---|---|---|
| `builtinServers.css.enabled` | `true`, `false` | `true` | Skip Hexes' squares in the CSS server's languages. |
| `builtinServers.css.languages` | Zed language names | `["CSS"]` | Languages where the CSS server draws colors. |
| `builtinServers.tailwind.enabled` | `true`, `false` | `true` | Skip Hexes' squares for hex values inside Tailwind classes, in Tailwind projects. |
| `builtinServers.tailwind.languages` | Zed language names | the 12 Zed starts Tailwind for | Languages where the Tailwind server runs. |
| `builtinServers.tailwind.configFiles` | file names | `tailwind.config.{js,cjs,mjs,ts,cts,mts}` | A folder with one of these is a Tailwind project. |
| `builtinServers.tailwind.packages` | package names; a trailing `*` matches a prefix | `["tailwindcss", "@tailwindcss/*"]` | A folder whose `package.json` depends on one of these is a Tailwind project. |

Language names are Zed's own, exactly as shown in the status bar (`"CSS"`, `"Vue.js"`, `"HTML+ERB"`). `extension.toml` sends these names to the server as language ids.

**Renamed in 0.6:** `deferTo` became `builtinServers.css.enabled` and `builtinServers.tailwind.enabled`. The old name shows a warning pointing to the new ones.

### Zed settings that affect Hexes

| Setting | Values | What it does |
|---|---|---|
| `lsp_document_colors` | `"inlay"` (default), `"background"`, `"border"`, `"none"` | How Zed draws colors: a separate square, a fill behind the text, an outline around it, or nothing (hover and copy still work). It's one editor-wide setting: it applies to **every** server that reports colors (Hexes, Zed's CSS and Tailwind servers, other extensions) in every language, and can't be set per language or per server. See [`lsp_document_colors`](#lsp_document_colors-how-zed-draws-colors). |
| `file_types` | map of language → patterns | Assigns file types Zed doesn't recognize to a language Hexes covers. See [Choosing file types](#choosing-file-types). |
| `languages.<Name>.language_servers` | list | `"!hexes"` turns Hexes off for that language; `"hexes"` turns it on where a language limits its servers. |
| `hover_popover_delay` | milliseconds | How long you hover before the popup appears. |

### How `swatchPosition` and `lsp_document_colors` combine

| `swatchPosition` | `"inlay"` | `"background"` | `"border"` |
|---|---|---|---|
| `"back"` (default) | square after the color | nothing | nothing |
| `"front"` | square before the color | whole color filled | whole color outlined |
| `"hash"` | same as `"front"` | only the `#` filled | only the `#` outlined |

Zed draws its square at the **start** of the range Hexes reports, and fills or outlines that range in the other modes. `"back"` reports an empty range at the end of the color, which is why it shows nothing in `background` and `border` modes. `"hash"` reports just the `#`.

### Pattern syntax (`include`, `exclude`)

- A pattern **without** `/` matches the file name: `*.css`, `*.{conf,ini}`.
- A pattern **with** `/` matches the path. A relative one matches anywhere in the path (`themes/**`, `src/**/*.css`), and one starting with `/` or `~/` is anchored there (`~/dotfiles/**`).
- `*` matches within one folder, `**` across folders, `?` one character, `[abc]` and `[!abc]` a set, and `{a,b}` alternatives.
- Matching ignores case.

### Where to put settings

- **Everywhere:** your user settings, `~/.config/zed/settings.json`.
- **One project:** `.zed/settings.json` in the project folder. This takes priority over your user settings for that project.

### When changes take effect

| What changed | When you see it |
|---|---|
| Hover, Copy actions | straight away |
| Squares, outlines, fills (including `include`/`exclude` and `swatchPosition`) | on your next edit, or when you switch to the file |
| OS light/dark switch (hash mode) | on your next edit, or when you switch to the file |
| `extension.toml` (language list) | after **Rebuild** in the Extensions panel, or restarting Zed |

Zed only asks for colors again on those events, and an extension can't make it ask sooner. If a change still doesn't show, run **`editor: restart language server`**.

## Copying colors

1. Put the cursor on a color, or right after it.
2. Press **⌘.** (**Ctrl+.** on Linux and Windows).
3. Pick *Copy #rrggbb*, *Copy rgb(…)* or *Copy hsl(…)*.

- The hex is always the full lowercase form, so `#F00` copies as `#ff0000`.
- Translucent colors keep their alpha: `#00ff0088`, `rgb(0 255 0 / 53%)`, `hsl(120 100% 50% / 53%)`.
- Selecting several colors lists Copy actions for each of them.
- The copied text always matches the popup.
- The actions never run on save. They use the `refactor.rewrite` kind, and Hexes ignores requests limited to other kinds, like organize-imports on save.

Clipboard tools used: `pbcopy` on macOS, `clip` on Windows, and on Linux `wl-copy`, `xclip` or `xsel` (install one). If none works, Zed shows an error notification.

## The hover popup

```
┌──────────────────────────────┐
│ ████████████████████████████ │  ← 240×40 bar of the color
│ #ff0000                      │
│ rgb(255 0 0)                 │
│ hsl(0 100% 50%)              │
│ ⌘. to copy                   │
└──────────────────────────────┘
```

- Translucent colors are drawn on a checkerboard.
- The bar is wider than the text lines, so it sets the popup width and fills it. With a very large font, the text can end up wider than the bar.
- The bar is drawn with a 4px clear strip on the left to balance the 4px right margin Zed adds to images, so the padding looks even.

## Light and dark themes (hash mode)

In hash mode, a single `#` outlined or filled in near-black would disappear on a dark theme, and near-white would disappear on a light one. So in hash mode only:

- Colors with less than 2:1 contrast against a typical editor background are nudged toward white (dark themes) or black (light themes), just enough to reach it.
- Translucent colors are drawn at 60% opacity or more.
- Colors that are already visible aren't changed.

| Color | Dark theme | Light theme |
|---|---|---|
| `#000000` | `#4d4d4d` | unchanged |
| `#ffffff` | unchanged | `#b3b3b3` |
| `#ff0000`, `#1e90ff` | unchanged | unchanged |

The hover popup and Copy actions always show the exact color. Other positions (`"back"`, `"front"`) always draw the exact color.

**How Hexes knows the theme:** a language server isn't told Zed's theme, so with `"appearance": "auto"` Hexes checks the OS appearance. It reads `AppleInterfaceStyle` on macOS, the GNOME `color-scheme` on Linux, and `AppsUseLightTheme` on Windows, rechecking at most every 5 seconds. This matches Zed when your theme follows the system (`"theme": { "mode": "system" }`). If your Zed theme is fixed, set `"appearance": "dark"` or `"light"` to match it.

## Choosing file types

Zed starts an extension's language server by **language**, not by file extension, and only for languages named in `extension.toml`. Hexes lists **159 languages**:

- Every language built into Zed (Rust, Python, Go, JavaScript, TypeScript, TSX, JSON, JSONC, YAML, CSS, C, C++, Markdown, Shell Script and more).
- Every language Color Highlight supports, including its Tera variants.
- Popular extension languages: SCSS, Sass, Less, Svelte, Astro, Vue.js, PHP, Ruby, Swift, Kotlin, Lua, Zig, tmux, TOML, INI, Nix, Twig, Blade, Liquid, Typst and more.
- Plain Text.

Listing a language you don't have installed is harmless. The full list is in `extension.toml`.

**A file type Zed doesn't recognize** has no language, so no language server runs for it. Assign it to a covered language with Zed's `file_types` setting:

```jsonc
"file_types": {
  "Plain Text": ["conf", "theme", "palette"],      // by extension
  "INI": ["*.colors", "**/.config/kitty/*.conf"],  // globs work too
  "tmux": ["**/tmux/*.conf"]
}
```

The file's syntax highlighting follows that language, so pick one that fits.

**A language that isn't listed:** add its exact name, as shown in Zed's status bar, to `languages` in `extension.toml`, then click **Rebuild** in the Extensions panel.

## Zed's built-in color servers

Zed doesn't detect colors itself. It draws the colors that language servers report, which is what `lsp_document_colors` controls. Two servers that come with Zed already report colors, so Hexes leaves their squares to them by default and avoids drawing a second square next to theirs.

| Server (comes with Zed) | Runs for | Colors it reports | What Hexes skips |
|---|---|---|---|
| CSS (`vscode-css-language-server`) | the CSS language only | every color value: hex, `rgb()`, `hsl()`, named colors | **all** squares in CSS files |
| Tailwind CSS (`tailwindcss-language-server`) | Astro, CSS, ERB, HTML+ERB, HEEx, HTML, JavaScript, TypeScript, TSX, PHP, Svelte, Vue.js, in Tailwind projects | Tailwind class names, including arbitrary values like `bg-[#ff0000]` | squares for hex values **inside a Tailwind class**, such as `bg-[#ff0000]`, `hover:text-[#fff]/50` or `[color:#00f]` |

**Hover and Copy always stay on.** Only the squares are skipped. The built-in servers don't offer the hover bar or the Copy actions.

**Why this is built in rather than a setting you add:** Zed extensions can't set defaults for you. There's no API for an extension to write to `settings.json` or to change another server's settings when it's installed. Zed's own source says as much next to the Tailwind registration: *"This can be driven by the `language_servers` setting once we have a way for extensions to provide their own default value for that setting."* So the server decides by itself. Its rules are ordinary settings under [`builtinServers`](#builtinservers-leaving-squares-to-zeds-own-servers), so you can turn them off or change the languages, config files and packages they use.

**How Hexes decides:**
- **CSS files:** Hexes skips squares when the file's language is in `builtinServers.css.languages` (`["CSS"]`). `extension.toml` sends Zed's own language names as language ids (`language_ids`), so the server knows each file's language exactly.
- **Tailwind classes:** a hex counts as inside a Tailwind class when it sits between an unclosed `[` and its `]` within one class-like word. `bg-[#ff0000]` counts; `"#ff0000"` or `colors["#ff0000"]` don't.
- **Tailwind projects:** the file's folder, or any folder above it, has one of `builtinServers.tailwind.configFiles` or a `package.json` that depends on one of `builtinServers.tailwind.packages` (by default `tailwindcss` or `@tailwindcss/*`). Checking parents too means monorepos work. Results are cached until settings change.

**Not covered** (Hexes still draws its squares):
- **SCSS, Less, PostCSS, Sass:** these come from extensions, not Zed itself. Whether their servers report colors depends on the extension.
- **`<style>` blocks and `style="…"` in HTML, Vue, Svelte and Astro:** the servers for those languages come from extensions and may report colors there too, giving two squares. If you see that, turn Hexes off for the language as described in [Troubleshooting](#troubleshooting).
- **JSON with color schemas:** Zed's JSON server colors values only where a JSON schema marks them as colors. That's rare, so Hexes doesn't skip JSON.

**Examples:**

You turned off Tailwind's color decorators, so Hexes should draw squares for hex values in Tailwind classes:

```jsonc
"lsp": { "hexes": { "settings": { "builtinServers": { "tailwind": { "enabled": false } } } } }
```

You turned off the CSS server, or want Hexes' squares everywhere:

```jsonc
"lsp": { "hexes": { "settings": { "builtinServers": { "css": { "enabled": false }, "tailwind": { "enabled": false } } } } }
```

Your SCSS extension's server also draws colors, so leave SCSS squares to it while keeping Hexes' hover and Copy there:

```jsonc
"lsp": { "hexes": { "settings": { "builtinServers": { "css": { "languages": ["CSS", "SCSS"] } } } } }
```

Your project pulls Tailwind in through a wrapper package:

```jsonc
"lsp": { "hexes": { "settings": { "builtinServers": { "tailwind": { "packages": ["tailwindcss", "@tailwindcss/*", "@acme/ui-tailwind"] } } } } }
```

With the CSS server drawing colors in CSS files, `swatchPosition` doesn't apply there. The CSS server marks the whole value in whatever style `lsp_document_colors` sets.

## Limitations

These come from how Zed draws things. An extension can't change them.

- **The `#` text itself can't be recolored.** A language server can only report color ranges, and Zed fills or outlines them. Text keeps the theme's color. `"hash"` is the closest option.
- **The inline square isn't perfectly centered.** Zed draws a 12px square inside a 14px space, offset 2px to one side, and it doesn't scale with your editor font. In `"back"` position it can sit very close to the last digit. Use `"background"` or `"border"` mode if this bothers you.
- **No copy button in the popup.** Zed turns off copy buttons in hover popups, and popup links can only open URLs or files. Copying goes through ⌘. instead.
- **No mouse events.** Language servers aren't told when the mouse enters or leaves text; hover is the only signal.
- **Squares update on edits.** Zed asks for colors again on edits and file switches, not when settings or the OS theme change.

## Troubleshooting

**A setting seems ignored:** look for a "Hexes settings" warning, and check the effective settings in the language server log (command palette → "language server logs" → `hexes`). Remember that lists replace the default rather than adding to it.

**No squares anywhere**
1. Check that the server is running: run `zed: open log` and search for `hexes`. Look for `starting language server process … hexes-server.js`.
2. After clicking **Rebuild**, Zed sometimes stops the server without starting it again. Quit and reopen Zed (`⌘Q`).
3. Check `include` in your settings. When it's set, **only** matching files get colors.

**No squares in one file:** check the language in the bottom-right of the status bar. It must be in `extension.toml`'s list. Also check the file isn't matched by `exclude`.

**`swatchPosition: "hash"` looks the same as `"front"`:** you're in `"inlay"` mode, the default. Set `"lsp_document_colors": "border"` or `"background"`.

**Squares disappeared after setting `"back"` with `background`/`border`:** that combination reports an empty range. Use `"front"` or `"hash"` with those modes.

**Two squares per color:** another server also reports colors.
- In CSS files or Tailwind classes, Hexes already leaves the squares to Zed's built-in servers. If you see two, check that `builtinServers.css.enabled` and `builtinServers.tailwind.enabled` aren't `false`.
- In SCSS and Less files, the SCSS or Less extension's server may report colors too. Add the language to `builtinServers.css.languages` (for example `["CSS", "SCSS"]`) to drop Hexes' squares there and keep its hover and Copy.
- Elsewhere, another extension such as Color Highlight is reporting colors. Uninstall it, or turn one off per language as above.

**No square on a hex in a CSS file or Tailwind class:** Hexes leaves those to Zed's built-in servers. If you've turned the CSS or Tailwind server off, set `builtinServers.css.enabled` or `builtinServers.tailwind.enabled` to `false`. If Tailwind is detected in a project that doesn't use it, adjust `builtinServers.tailwind.configFiles` or `packages`. See [Zed's built-in color servers](#zeds-built-in-color-servers).

**"Failed to install dev extension: compiling Rust extension":** the log says `running rustc: No such file or directory`. Rust isn't installed with rustup, or Zed was started before Rust was installed. Quit and reopen Zed.

**Copy does nothing on Linux:** install `wl-copy` (Wayland), `xclip` or `xsel`.

## How it works

```
Zed ──(starts)──▶ extension.wasm (src/lib.rs)
                    │  writes the embedded server script and defaults.json to the work dir
                    │  and returns: <Zed's node> hexes-server.js --stdio
                    ▼
                  hexes-server.js  ◀──LSP over stdio──▶  Zed
```

| Part | File | Role |
|---|---|---|
| Manifest | `extension.toml` | Declares the `hexes` language server and its 159 languages |
| Extension | `src/lib.rs` | Writes the server and its defaults to the work dir and starts the server with Zed's Node; passes `lsp.hexes.settings` as startup options and in response to settings requests |
| Defaults | `server/defaults.json` | Every built-in value; your settings are merged over it |
| Language server | `server/hexes-server.js` | Dependency-free Node LSP server: finds colors, answers hover, color and copy requests |

Language server features used:

| LSP request | Used for |
|---|---|
| `textDocument/documentColor` | The squares, fills and outlines |
| `textDocument/colorPresentation` | Color edits; always replaces the full hex |
| `textDocument/hover` | The popup |
| `textDocument/codeAction` + `workspace/executeCommand` | The Copy actions |
| `workspace/configuration` + `didChangeConfiguration` | Reading settings and changes to them |

Positions use UTF-16 offsets, the LSP default, so colors after emoji or accented characters line up correctly.

## Development

```
hexes/
├── extension.toml         # manifest + language list
├── Cargo.toml             # Rust crate (zed_extension_api)
├── src/lib.rs             # extension: starts the server
└── server/
    ├── defaults.json      # every default setting
    └── hexes-server.js    # language server (no dependencies)
```

- **Build check:** `cargo build --release --target wasm32-wasip2`. Zed builds it itself when you install or rebuild.
- **Run the server by hand:** `node server/hexes-server.js --stdio`. It speaks LSP on stdin and stdout.
- **Try changes in Zed:** Extensions panel (`⌘⇧X`) → **Rebuild** on Hexes. If the server doesn't come back, restart Zed.
- **Logs:** `zed: open log` shows startup and build messages. The server's own messages, including errors it writes to stderr, are in Zed's language server logs: search the command palette for "language server logs" and pick `hexes`.

## License

MIT. See [LICENSE](LICENSE).
