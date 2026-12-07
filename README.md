# Hexes

A Zed extension that highlights hex color strings and shows a color square when you hover them.

Supported forms: `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa` (alpha last, as in CSS).

- **Highlighting**: each color is reported to Zed as an LSP *document color*, so Zed draws a swatch next to it (or tints it, depending on your settings).
- **Hover**: hovering a color shows a 48×48 square of that color (on a checkerboard if it is translucent), along with its `rgb()` and `hsl()` values.

## How it works

The extension embeds a small Node language server with no dependencies (`server/hexes-server.js`). When Zed starts the server, the extension writes the script to its work directory and runs it with the Node binary that comes with Zed. You don't install anything else.

## Install (dev extension)

1. Install Rust with **rustup**. Zed compiles extensions to WASM and needs a rustup toolchain; Homebrew's `rust` won't work.
   ```sh
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
2. In Zed, open the command palette and run **`zed: install dev extension`**, then pick this folder (`~/Development/zed/hexes`).
3. Open any file that contains `#ff0000`.

## Settings

How the colors look is set by Zed's own `lsp_document_colors` setting (in `settings.json`):

```jsonc
{
  // "inlay"      – small square before the color (default)
  // "background" – tint the color text itself
  // "border"     – outline the color text
  // "none"       – hover only
  "lsp_document_colors": "background"
}
```

## Choosing which files get colors

Zed attaches an extension's language server by **language**, not by file extension, and only to languages named in the extension's `extension.toml`. Hexes lists about 150 languages, including many that only exist when another extension is installed. Listing a language you don't have is harmless.

You have three settings to work with:

### 1. Add file types Zed doesn't recognize: `file_types`

Map unknown extensions or file names to a language Hexes covers (for example `Plain Text`, `INI` or `CSS`) using Zed's built-in `file_types` setting:

```jsonc
{
  "file_types": {
    "Plain Text": ["conf", "theme", "palette"],  // *.conf, *.theme, *.palette
    "INI": ["*.colors", "**/.config/kitty/*.conf"], // globs work too
    "CSS": ["pcss"]
  }
}
```

The file's syntax highlighting will follow that language too, so pick one that fits.

### 2. Choose files with patterns: `lsp.hexes.settings`

```jsonc
{
  "lsp": {
    "hexes": {
      "settings": {
        // Optional. If set, ONLY files matching one of these get colors.
        "include": ["*.{css,scss,conf}", "themes/**", "~/dotfiles/**"],
        // Files matching any of these never get colors (applied after include).
        "exclude": ["*.min.*", "**/node_modules/**", "**/dist/**"]
      }
    }
  }
}
```

Pattern rules:
- A pattern with no `/` matches the **file name** (`*.css`, `*.{conf,ini}`).
- A pattern with a `/` matches the **path**. A relative one matches anywhere in the path (`themes/**`, `src/**/*.css`), and one starting with `/` or `~/` is anchored there.
- Supports `*`, `**`, `?`, `[abc]`, `[!abc]` and `{a,b}`. Matching ignores case.

Changes take effect when you next edit or switch to a file. You don't need to restart.

### 3. Turn it on or off per language: `language_servers`

If a language limits which servers run, add `"hexes"` to its list, or use `"!hexes"` to turn it off for that language:

```jsonc
{ "languages": {
    "Python":   { "language_servers": ["...", "hexes"] },
    "Markdown": { "language_servers": ["!hexes", "..."] }
} }
```

### Adding a language that isn't listed

If a language you use (from some other extension) isn't in the list, add its exact name, as shown in Zed's status bar, to `languages` in `extension.toml`. Then reinstall the dev extension.

## Testing the server without Zed

```sh
node server/hexes-server.js --stdio   # speaks LSP over stdin/stdout
```
