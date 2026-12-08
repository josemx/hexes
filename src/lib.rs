use std::fs;
use zed_extension_api::{
    self as zed, serde_json, settings::LspSettings, LanguageServerId,
    LanguageServerInstallationStatus as Status, Result,
};

/// GitHub repository whose releases carry the language server.
const GITHUB_REPO: &str = "josemx/hexes";
/// Release assets the server needs. They are downloaded side by side, since
/// the server reads `defaults.json` from its own folder.
const SERVER_SCRIPT: &str = "hexes-server.js";
const SERVER_ASSETS: [&str; 2] = [SERVER_SCRIPT, "defaults.json"];
/// Downloads go into `hexes-server-<version>/` in the extension's work folder.
const VERSION_DIR_PREFIX: &str = "hexes-server-";

struct HexesExtension {
    cached_script_path: Option<String>,
}

impl HexesExtension {
    /// Path of the server script, downloading the latest release if needed.
    fn server_script_path(&mut self, id: &LanguageServerId) -> Result<String> {
        if let Some(path) = &self.cached_script_path {
            if is_file(path) {
                return Ok(path.clone());
            }
        }

        zed::set_language_server_installation_status(id, &Status::CheckingForUpdate);
        let release = match zed::latest_github_release(
            GITHUB_REPO,
            zed::GithubReleaseOptions {
                require_assets: true,
                pre_release: false,
            },
        ) {
            Ok(release) => release,
            // Offline or rate-limited: fall back to an earlier download.
            Err(err) => {
                zed::set_language_server_installation_status(id, &Status::None);
                let path = newest_downloaded_script()
                    .ok_or_else(|| format!("hexes: failed to find a server release: {err}"))?;
                self.cached_script_path = Some(path.clone());
                return Ok(path);
            }
        };

        let version_dir = format!("{VERSION_DIR_PREFIX}{}", release.version);
        let downloaded = SERVER_ASSETS
            .iter()
            .all(|name| is_file(&format!("{version_dir}/{name}")));
        if !downloaded {
            zed::set_language_server_installation_status(id, &Status::Downloading);
            if let Err(err) = download_release(&release, &version_dir) {
                let _ = fs::remove_dir_all(&version_dir);
                zed::set_language_server_installation_status(id, &Status::Failed(err.clone()));
                return Err(err);
            }
            remove_other_versions(&version_dir);
        }

        zed::set_language_server_installation_status(id, &Status::None);
        let path = absolute(&format!("{version_dir}/{SERVER_SCRIPT}"))?;
        self.cached_script_path = Some(path.clone());
        Ok(path)
    }
}

fn is_file(path: &str) -> bool {
    fs::metadata(path).is_ok_and(|stat| stat.is_file())
}

fn absolute(path: &str) -> Result<String> {
    let dir = std::env::current_dir()
        .map_err(|err| format!("hexes: failed to resolve work directory: {err}"))?;
    Ok(dir.join(path).to_string_lossy().to_string())
}

fn download_release(release: &zed::GithubRelease, version_dir: &str) -> Result<()> {
    fs::create_dir_all(version_dir)
        .map_err(|err| format!("hexes: failed to create {version_dir}: {err}"))?;
    for name in SERVER_ASSETS {
        let asset = release
            .assets
            .iter()
            .find(|asset| asset.name == name)
            .ok_or_else(|| format!("hexes: release {} has no {name}", release.version))?;
        zed::download_file(
            &asset.download_url,
            &format!("{version_dir}/{name}"),
            zed::DownloadedFileType::Uncompressed,
        )
        .map_err(|err| format!("hexes: failed to download {name}: {err}"))?;
    }
    Ok(())
}

/// Deletes downloads of other versions.
fn remove_other_versions(keep: &str) {
    let Ok(entries) = fs::read_dir(".") else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with(VERSION_DIR_PREFIX) && name != keep {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// The most recently downloaded server script, if any.
fn newest_downloaded_script() -> Option<String> {
    fs::read_dir(".")
        .ok()?
        .flatten()
        .filter(|entry| {
            entry
                .file_name()
                .to_string_lossy()
                .starts_with(VERSION_DIR_PREFIX)
        })
        .filter_map(|entry| {
            let script = entry.path().join(SERVER_SCRIPT);
            let modified = fs::metadata(&script).ok()?.modified().ok()?;
            Some((modified, script))
        })
        .max_by_key(|(modified, _)| *modified)
        .and_then(|(_, script)| absolute(&script.to_string_lossy()).ok())
}

/// The user's `lsp.hexes` settings from settings.json.
fn lsp_settings(id: &LanguageServerId, worktree: &zed::Worktree) -> Option<LspSettings> {
    LspSettings::for_worktree(id.as_ref(), worktree).ok()
}

/// The user's `lsp.hexes.settings` object, or `{}`.
fn user_settings(id: &LanguageServerId, worktree: &zed::Worktree) -> serde_json::Value {
    lsp_settings(id, worktree)
        .and_then(|s| s.settings)
        .unwrap_or_else(|| serde_json::json!({}))
}

impl zed::Extension for HexesExtension {
    fn new() -> Self {
        Self {
            cached_script_path: None,
        }
    }

    fn language_server_command(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<zed::Command> {
        // `lsp.hexes.binary.path` replaces the download: a `.js` file runs with
        // Zed's Node (handy when working on the server), anything else runs as
        // a command of its own.
        let binary = lsp_settings(language_server_id, worktree).and_then(|s| s.binary);
        let (path, arguments, env) = match binary {
            Some(b) => (b.path, b.arguments, b.env),
            None => (None, None, None),
        };
        let arguments = arguments.unwrap_or_else(|| vec!["--stdio".to_string()]);
        let env = env.map(|env| env.into_iter().collect()).unwrap_or_default();

        let script = match path {
            Some(path) if !path.ends_with(".js") => {
                return Ok(zed::Command {
                    command: path,
                    args: arguments,
                    env,
                })
            }
            Some(path) => path,
            None => self.server_script_path(language_server_id)?,
        };

        let mut args = vec![script];
        args.extend(arguments);
        Ok(zed::Command {
            command: zed::node_binary_path()?,
            args,
            env,
        })
    }

    fn language_server_initialization_options(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<serde_json::Value>> {
        Ok(Some(user_settings(language_server_id, worktree)))
    }

    fn language_server_workspace_configuration(
        &mut self,
        language_server_id: &LanguageServerId,
        worktree: &zed::Worktree,
    ) -> Result<Option<serde_json::Value>> {
        // Wrapped under "hexes" so a `workspace/configuration` pull for the
        // "hexes" section finds it; the server also accepts it unwrapped.
        Ok(Some(serde_json::json!({
            "hexes": user_settings(language_server_id, worktree)
        })))
    }
}

zed::register_extension!(HexesExtension);
