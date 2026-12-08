# Hexes

A [Zed](https://zed.dev) extension that previews hex colors in 159 languages.

- **Inline:** a square next to each color, or a fill or outline around it.
- **Hover:** a bar of the color with its hex, `rgb()` and `hsl()` values.
- **Copy:** **⌘.** (Ctrl+. on Linux and Windows) on a color to copy it as hex, `rgb()` or `hsl()`.

Detects `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`. Not `rgb()`, `hsl()` or named colors.

To install from source, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Examples

Settings go in Zed's `settings.json` (`zed: open settings`), or `.zed/settings.json` for one project.

Square after the color instead of before:
```jsonc
"lsp": { "hexes": { "settings": { "swatchPosition": "back" } } }
```

Color only the `#`:
```jsonc
"lsp_document_colors": "border",
"lsp": { "hexes": { "settings": { "swatchPosition": "hash" } } }
```

Skip generated files:
```jsonc
"lsp": { "hexes": { "settings": { "exclude": ["*.min.*", "**/node_modules/**"] } } }
```

## Options

Every option at its default. Hexes options go under `lsp.hexes.settings`; set only what you want to change. Objects merge key by key, everything else (including lists) replaces the default. Invalid values fall back to the default with a warning.

```json
{
  "lsp_document_colors": "inlay",
  "lsp": {
    "hexes": {
      "settings": {
        "swatchPosition": "front",
        "appearance": "auto",
        "include": [],
        "exclude": [],
        "hexLengths": [3, 4, 6, 8],
        "formats": ["hex", "rgb", "hsl"],
        "hover": {
          "swatch": true,
          "swatchWidth": 240,
          "swatchHeight": 40,
          "copyHint": true
        },
        "hashMode": {
          "adjustForTheme": true,
          "minContrast": 2,
          "minAlpha": 0.6,
          "darkBackground": "#18181b",
          "lightBackground": "#fafafa"
        },
        "builtinServers": {
          "css": {
            "enabled": true,
            "languages": ["CSS"]
          },
          "tailwind": {
            "enabled": true,
            "languages": [
              "Astro", "CSS", "ERB", "HEEx", "HTML", "HTML+ERB", "JavaScript",
              "PHP", "Svelte", "TSX", "TypeScript", "Vue.js"
            ],
            "configFiles": [
              "tailwind.config.js", "tailwind.config.cjs", "tailwind.config.mjs",
              "tailwind.config.ts", "tailwind.config.cts", "tailwind.config.mts"
            ],
            "packages": ["tailwindcss", "@tailwindcss/*"]
          }
        },
        "clipboardCommand": []
      }
    }
  }
}
```

| Option | Values | Default | Description |
|---|---|---|---|
| `lsp_document_colors` | `"inlay"`, `"background"`, `"border"`, `"none"` | `"inlay"` | Zed's setting for how colors are drawn: a square, a fill, an outline, or nothing. Applies to every language server. See [below](#lsp_document_colors). |
| `swatchPosition` | `"front"`, `"back"`, `"hash"` | `"front"` | Which part of the color is marked: the whole color, the end of it, or only the `#`. |
| `appearance` | `"auto"`, `"light"`, `"dark"` | `"auto"` | Theme brightness used by `hashMode`. `"auto"` follows the OS. |
| `include` | [glob patterns](#patterns) | `[]` | If set, only matching files get colors. |
| `exclude` | glob patterns | `[]` | Matching files are skipped. |
| `hexLengths` | any of `3`, `4`, `6`, `8` | `[3, 4, 6, 8]` | Hex lengths that count as colors. `[6, 8]` ignores `#fff` and issue numbers like `#123`. |
| `formats` | any of `"hex"`, `"rgb"`, `"hsl"` | `["hex", "rgb", "hsl"]` | Formats in the hover and Copy actions, in order. `[]` removes them. |
| `clipboardCommand` | command and arguments | `[]` | Command Copy pipes text into. `[]` uses `pbcopy`, `clip`, `wl-copy`, `xclip` or `xsel`. |
| `hover.swatch` | `true`, `false` | `true` | Show the color bar in the hover. |
| `hover.swatchWidth` | 8 to 2000 | `240` | Bar width in px. |
| `hover.swatchHeight` | 4 to 400 | `40` | Bar height in px. |
| `hover.copyHint` | `true`, `false` | `true` | Show ⌘. in the color bar. On Linux and Windows, or without a bar, it's a "Ctrl+. to copy" line instead. |
| `hashMode.adjustForTheme` | `true`, `false` | `true` | In `"hash"` position, nudge colors that would be invisible on the background. |
| `hashMode.minContrast` | 1 to 21 | `2` | Contrast ratio a nudged color must reach. |
| `hashMode.minAlpha` | 0 to 1 | `0.6` | Lowest opacity for translucent colors. `0` keeps the real alpha. |
| `hashMode.darkBackground` | hex color | `"#18181b"` | Background assumed on dark themes. |
| `hashMode.lightBackground` | hex color | `"#fafafa"` | Background assumed on light themes. |
| `builtinServers.css.enabled` | `true`, `false` | `true` | Leave squares to Zed's CSS server in its languages. |
| `builtinServers.css.languages` | Zed language names | `["CSS"]` | Where the CSS server draws colors. |
| `builtinServers.tailwind.enabled` | `true`, `false` | `true` | Leave squares in Tailwind classes to Zed's Tailwind server. |
| `builtinServers.tailwind.languages` | Zed language names | see config | Where the Tailwind server runs. |
| `builtinServers.tailwind.configFiles` | file names | `tailwind.config.*` | A folder with one of these is a Tailwind project. |
| `builtinServers.tailwind.packages` | package names, `*` suffix allowed | `["tailwindcss", "@tailwindcss/*"]` | A `package.json` depending on one of these marks a Tailwind project. |

Language names are Zed's, as shown in the status bar.

### `lsp_document_colors`

Zed's own setting. It controls how Zed draws colors from every language server, not just Hexes, and can't be set per language. Hexes only picks which part of the text to mark, through `swatchPosition`:

| `swatchPosition` | `"inlay"` | `"background"` | `"border"` |
|---|---|---|---|
| `"front"` | square before the color | color filled | color outlined |
| `"back"` | square after the color | nothing | nothing |
| `"hash"` | same as `"front"` | `#` filled | `#` outlined |

> [!NOTE]
> **Light and dark themes.** In `"hash"` mode, a single `#` in near-black would disappear on a dark theme, and near-white on a light one. Hexes nudges those colors just enough to stay visible, based on your OS appearance. If your Zed theme doesn't follow the system, set `appearance` to `"light"` or `"dark"`. Turn it off with `hashMode.adjustForTheme: false`. Hover and Copy always use the exact color.

### Patterns

A pattern without `/` matches the file name (`*.css`), one with `/` matches the path (`src/**`, `~/dotfiles/**`). Supports `*`, `**`, `?`, `[abc]` and `{a,b}`, case-insensitive.

### Built-in color servers

Zed's CSS and Tailwind servers already draw colors in CSS files and Tailwind classes like `bg-[#ff0000]`, so Hexes doesn't draw a second square there. Hover and Copy still work. Change or turn this off under `builtinServers`.

## File types

Hexes runs for the languages listed in [`extension.toml`](extension.toml). To use it with a file Zed doesn't recognize, map it to a listed language:

```jsonc
"file_types": { "tmux": ["**/tmux/*.conf"], "Plain Text": ["theme"] }
```

To turn Hexes off for a language:

```jsonc
"languages": { "Markdown": { "language_servers": ["!hexes", "..."] } }
```

## Troubleshooting

- **Nothing shows:** Hexes downloads its server from [GitHub Releases](https://github.com/josemx/hexes/releases) the first time it starts, so it needs internet access once. Quit and reopen Zed. Check `include` isn't limiting files, and that the file's language (bottom-right of the status bar) is in `extension.toml`.
- **`"hash"` looks like `"front"`:** set `lsp_document_colors` to `"border"` or `"background"`.
- **Two squares per color:** another extension, such as Color Highlight, also reports colors.
- **A setting seems ignored:** open the language server logs for `hexes`. They show the settings in effect.
- **Copy does nothing on Linux:** install `wl-copy`, `xclip` or `xsel`.

## License

MIT. See [LICENSE](LICENSE).
