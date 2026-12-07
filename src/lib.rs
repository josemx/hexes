use std::{env, fs};
use zed_extension_api::{
    self as zed, serde_json, settings::LspSettings, LanguageServerId, Result,
};

/// The language server is a dependency-free Node script embedded in the
/// extension. On start it is written to the extension's work directory and
/// run with the Node binary that ships with Zed.
const SERVER_SOURCE: &str = include_str!("../server/hexes-server.js");
const SERVER_FILE: &str = "hexes-server.js";

struct HexesExtension;

impl HexesExtension {
    fn server_script_path(&self) -> Result<String> {
        // Always rewrite so an updated extension never runs a stale server.
        fs::write(SERVER_FILE, SERVER_SOURCE)
            .map_err(|err| format!("hexes: failed to write {SERVER_FILE}: {err}"))?;
        let dir = env::current_dir()
            .map_err(|err| format!("hexes: failed to resolve work directory: {err}"))?;
        Ok(dir.join(SERVER_FILE).to_string_lossy().to_string())
    }

    /// The user's `lsp.hexes.settings` object from settings.json, or `{}`.
    fn user_settings(id: &LanguageServerId, worktree: &zed::Worktree) -> serde_json::Value {
        LspSettings::for_worktree(id.as_ref(), worktree)
            .ok()
            .and_then(|s| s.settings)
            .unwrap_or_else(|| serde_json::json!({}))
    }
}

impl zed::Extension for HexesExtension {
    fn new() -> Self {
        Self
    }

    fn language_server_command(
        &mut self,
        _language_server_id: &LanguageServerId,
        _worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args: vec![self.server_script_path()?, "--stdio".to_string()],
            env: Default::default(),
        })
    }

    fn language_server_initialization_options(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<serde_json::Value>> {
        Ok(Some(Self::user_settings(language_server_id, worktree)))
    }

    fn language_server_workspace_configuration(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<serde_json::Value>> {
        // Wrapped under "hexes" so a `workspace/configuration` pull for the
        // "hexes" section finds it; the server also accepts it unwrapped.
        Ok(Some(serde_json::json!({
            "hexes": Self::user_settings(language_server_id, worktree)
        })))
    }
}

zed::register_extension!(HexesExtension);
