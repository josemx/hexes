# Contributing

## Install from source

1. Install Rust with [rustup](https://rustup.rs). Homebrew's `rust` won't work, because Zed needs a rustup toolchain to compile extensions to WebAssembly.
   ```sh
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   ```
   If Zed was open, quit and reopen it (`⌘Q`) so it can find `rustc`.
2. In Zed, run **`zed: install dev extension`** from the command palette and pick this folder.

The language server runs on the Node that ships with Zed, so you don't need to install Node.

## Project layout

```
hexes/
├── extension.toml         # manifest and language list
├── Cargo.toml
├── src/lib.rs             # starts the server with Zed's Node
└── server/
    ├── defaults.json      # default settings
    └── hexes-server.js    # language server, no dependencies
```

## How it works

Zed loads `src/lib.rs` as WebAssembly. It writes `hexes-server.js` and `defaults.json` to the extension's work folder and starts the server with Zed's Node. User settings from `lsp.hexes.settings` are passed at startup and whenever they change, and the server merges them over `defaults.json`.

The server is a plain LSP server over stdio:

| Request | Used for |
|---|---|
| `textDocument/documentColor` | squares, fills and outlines |
| `textDocument/colorPresentation` | color edits |
| `textDocument/hover` | the popup |
| `textDocument/codeAction`, `workspace/executeCommand` | Copy actions |
| `workspace/configuration`, `workspace/didChangeConfiguration` | settings |

Zed decides how colors are drawn (`lsp_document_colors`). The server only reports which range of text is which color.

## Development

- **Build:** `cargo build --release --target wasm32-wasip2`. Zed builds it itself on install.
- **Try a change:** Extensions panel (`⌘⇧X`) → **Rebuild** on Hexes. If the server doesn't come back, restart Zed.
- **Run the server alone:** `node server/hexes-server.js --stdio`.
- **Logs:** `zed: open log` for build and startup errors, and the language server logs for `hexes` for the server's own output.
- **Adding a language:** add its name, exactly as Zed shows it in the status bar, to `languages` and `language_ids` in `extension.toml`.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `docs:`, `chore:`.
