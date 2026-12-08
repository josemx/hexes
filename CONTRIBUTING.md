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
├── src/lib.rs             # downloads and starts the server
└── server/
    ├── defaults.json      # default settings
    └── hexes-server.js    # language server, no dependencies
```

## How it works

Zed loads `src/lib.rs` as WebAssembly. Zed doesn't allow bundling a language server in an extension, so on first start it downloads `hexes-server.js` and `defaults.json` from the latest [GitHub release](https://github.com/josemx/hexes/releases) into the extension's work folder, then runs the server with Zed's Node. It keeps only the newest download and reuses it when offline. User settings from `lsp.hexes.settings` are passed at startup and whenever they change, and the server merges them over `defaults.json`.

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
- **Try an extension change:** Extensions panel (`⌘⇧X`) → **Rebuild** on Hexes. If the server doesn't come back, restart Zed.
- **Try a server change:** the extension normally runs the released server, so point it at your local copy instead. Then run `editor: restart language server` after each change.
  ```json
  "lsp": {
    "hexes": {
      "binary": {
        "path": "/absolute/path/to/node",
        "arguments": ["/absolute/path/to/hexes/server/hexes-server.js", "--stdio"]
      }
    }
  }
  ```
  Zed runs `binary.path` itself, so it has to be Node (`which node`), not the script.
- **Run the server alone:** `node server/hexes-server.js --stdio`.
- **Logs:** `zed: open log` for build and startup errors, and the language server logs for `hexes` for the server's own output.
- **Adding a language:** add its name, exactly as Zed shows it in the status bar, to `languages` and `language_ids` in `extension.toml`.

## Releasing

1. Bump `version` in `extension.toml`, `Cargo.toml` and `serverInfo` in `server/hexes-server.js`.
2. Commit, tag and push:
   ```sh
   git tag v0.7.0 && git push origin main v0.7.0
   ```
3. Publish the server files as release assets. Users get the new server the next time Zed starts the extension.
   ```sh
   gh release create v0.7.0 server/hexes-server.js server/defaults.json --generate-notes
   ```
4. For extension changes, update the submodule and `version` for `hexes-lsp` in [zed-industries/extensions](https://github.com/zed-industries/extensions).

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `docs:`, `chore:`.
