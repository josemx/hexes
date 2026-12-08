# Hexes

A [Zed](https://zed.dev) extension that previews hex colors in 159 languages.

- **Inline:** a square next to each color, or a fill or outline around it.
- **Hover:** a bar of the color with its hex, `rgb()` and `hsl()` values.
- **Copy:** **⌘.** (Ctrl+. on Linux and Windows) on a color to copy it as hex, `rgb()` or `hsl()`.

Detects `#rgb`, `#rgba`, `#rrggbb` and `#rrggbbaa`. Not `rgb()`, `hsl()` or named colors.

To install from source, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Examples

Settings go in Zed's `settings.json` (`zed: open settings`), or `.zed/settings.json` for one project.

Square before the color instead of after:
```jsonc
"lsp": { "hexes": { "settings": { "swatchPosition": "front" } } }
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

Every option at its default. Paste only what you want to change: objects merge key by key, everything else (including lists) replaces the default. Invalid values fall back to the default with a warning.

```jsonc
{
  "lsp_document_colors": "inlay",  // "inlay" | "background" | "border" | "none"

  "lsp": {
    "hexes": {
      "settings": {
        "swatchPosition": "back",      // "back" | "front" | "hash"
        "appearance": "auto",          // "auto" | "light" | "dark"
        "include": [],                 // glob patterns; if set, only these files
        "exclude": [],                 // glob patterns; these files are skipped
        "hexLengths": [3, 4, 6, 8],    // any of 3, 4, 6, 8
        "formats": ["hex", "rgb", "hsl"], // hover lines and Copy actions, in order
        "clipboardCommand": [],        // e.g. ["xclip", "-selection", "clipboard"]; [] = auto

        "hover": {
          "swatch": true,              // show the color bar
          "swatchWidth": 240,          // 8 to 2000 px
          "swatchHeight": 40,          // 4 to 400 px
          "copyHint": true             // show "⌘. to copy"
        },

        "hashMode": {
          "adjustForTheme": true,      // nudge colors that would be invisible
          "minContrast": 2,            // 1 to 21
          "minAlpha": 0.6,             // 0 to 1
          "darkBackground": "#18181b", // your dark theme's background
          "lightBackground": "#fafafa" // your light theme's background
        },

        "builtinServers": {
          "css": {
            "enabled": true,
            "languages": ["CSS"]
          },
          "tailwind": {
            "enabled": true,
            "languages": [
              "Astro", "CSS", "ERB", "HEEx", "HTML", "HTML+ERB",
              "JavaScript", "PHP", "Svelte", "TSX", "TypeScript", "Vue.js"
            ],
            "configFiles": [
              "tailwind.config.js", "tailwind.config.cjs", "tailwind.config.mjs",
              "tailwind.config.ts", "tailwind.config.cts", "tailwind.config.mts"
            ],
            "packages": ["tailwindcss", "@tailwindcss/*"]
          }
        }
      }
    }
  }
}
```

### `lsp_document_colors`

Zed's own setting. It controls how Zed draws colors from every language server, not just Hexes, and can't be set per language. Hexes only picks which part of the text to mark, through `swatchPosition`:

| `swatchPosition` | `"inlay"` | `"background"` | `"border"` |
|---|---|---|---|
| `"back"` | square after the color | nothing | nothing |
| `"front"` | square before the color | color filled | color outlined |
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

- **Nothing shows:** quit and reopen Zed. Check `include` isn't limiting files, and that the file's language (bottom-right of the status bar) is in `extension.toml`.
- **`"hash"` looks like `"front"`:** set `lsp_document_colors` to `"border"` or `"background"`.
- **Two squares per color:** another extension, such as Color Highlight, also reports colors.
- **A setting seems ignored:** open the language server logs for `hexes`. They show the settings in effect.
- **Copy does nothing on Linux:** install `wl-copy`, `xclip` or `xsel`.

## License

MIT. See [LICENSE](LICENSE).
