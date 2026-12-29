use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, WebviewWindow};

/// Filename persisted inside Tauri's `$APPDATA` directory for hot-updated / imported bundles.
pub const BUNDLE_FILE_NAME: &str = "stronghold_bundle.json";

/// Resolves the local bundle file path within a base application data directory.
pub fn resolve_bundle_path_in_dir(base_dir: &Path) -> PathBuf {
    base_dir.join(BUNDLE_FILE_NAME)
}

/// Computes the sibling temporary file path used for atomic write + rename.
fn atomic_temp_path(target_path: &Path) -> PathBuf {
    let mut os_name = target_path
        .file_name()
        .map(|name| name.to_os_string())
        .unwrap_or_else(|| BUNDLE_FILE_NAME.into());
    os_name.push(".tmp");
    target_path.with_file_name(os_name)
}

/// Reads the persisted local bundle JSON if present, returning `Ok(None)` when absent.
pub fn read_bundle_at_path(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(content) => Ok(Some(content)),
        Err(err) if err.kind() == ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!(
            "Failed to read local bundle at '{}': {err}",
            path.display()
        )),
    }
}

/// Atomically writes `json` to `path` via a sibling `.tmp` file + rename.
/// If `json.trim().is_empty()`, removes the file instead (idempotent when already absent).
pub fn write_bundle_atomic(path: &Path, json: &str) -> Result<(), String> {
    if json.trim().is_empty() {
        return match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == ErrorKind::NotFound => Ok(()),
            Err(err) => Err(format!(
                "Failed to remove local bundle at '{}': {err}",
                path.display()
            )),
        };
    }

    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| {
            format!(
                "Failed to create app data directory '{}': {err}",
                parent.display()
            )
        })?;
    }

    let tmp_path = atomic_temp_path(path);

    let write_result = (|| -> std::io::Result<()> {
        let mut file = File::create(&tmp_path)?;
        file.write_all(json.as_bytes())?;
        file.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to write temporary bundle at '{}': {err}",
            tmp_path.display()
        ));
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(format!(
            "Failed to atomically replace bundle '{}' with '{}': {err}",
            path.display(),
            tmp_path.display()
        ));
    }

    Ok(())
}

fn resolve_bundle_path(app: &AppHandle) -> Result<PathBuf, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|err| format!("Failed to resolve Tauri app data directory: {err}"))?;
    Ok(resolve_bundle_path_in_dir(&app_data_dir))
}

#[tauri::command]
fn read_local_bundle(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = resolve_bundle_path(&app)?;
    read_bundle_at_path(&path)
}

#[tauri::command]
fn write_local_bundle(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let path = resolve_bundle_path(&app)?;
    write_bundle_atomic(&path, &json)
}

#[tauri::command]
fn get_bundle_storage_path(app: tauri::AppHandle) -> Result<String, String> {
    let path = resolve_bundle_path(&app)?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn set_always_on_top(window: tauri::WebviewWindow, always_on_top: bool) -> Result<(), String> {
    window
        .set_always_on_top(always_on_top)
        .map_err(|err| format!("Failed to update always-on-top window state: {err}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            read_local_bundle,
            write_local_bundle,
            get_bundle_storage_path,
            set_always_on_top,
        ])
        .run(tauri::generate_context!())
        .expect("error while running 卫戍协议助手 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempTestDir {
        path: PathBuf,
    }

    impl TempTestDir {
        fn new(label: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .expect("system clock before UNIX_EPOCH")
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "weishu_desktop_test_{label}_{}_{}",
                std::process::id(),
                nanos
            ));
            fs::create_dir_all(&dir).expect("failed to create temp test directory");
            Self { path: dir }
        }
    }

    impl Drop for TempTestDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.path);
        }
    }

    #[test]
    fn read_missing_bundle_returns_none() {
        let dir = TempTestDir::new("missing");
        let target = resolve_bundle_path_in_dir(&dir.path);

        let result = read_bundle_at_path(&target).expect("reading missing file should succeed");
        assert_eq!(result, None);
    }

    #[test]
    fn write_and_read_bundle_atomic_roundtrip() {
        let dir = TempTestDir::new("roundtrip");
        let nested_dir = dir.path.join("nested").join("appdata");
        let target = resolve_bundle_path_in_dir(&nested_dir);
        let payload = r#"{"manifest":{"bundleVersion":"2026.12.29.1","name":"卫戍协议·规程"}}"#;

        write_bundle_atomic(&target, payload).expect("atomic write should succeed");

        assert!(target.exists(), "target bundle file should exist");
        assert!(
            !atomic_temp_path(&target).exists(),
            "temporary .tmp file should be moved away after rename"
        );

        let loaded = read_bundle_at_path(&target).expect("read should succeed");
        assert_eq!(loaded.as_deref(), Some(payload));
    }

    #[test]
    fn overwrite_existing_bundle_replaces_atomically() {
        let dir = TempTestDir::new("overwrite");
        let target = resolve_bundle_path_in_dir(&dir.path);

        write_bundle_atomic(&target, r#"{"version":1}"#).expect("initial write should succeed");
        write_bundle_atomic(&target, r#"{"version":2,"hotfix":"V3_1_1"}"#)
            .expect("atomic overwrite should succeed");

        assert!(!atomic_temp_path(&target).exists());
        let loaded = read_bundle_at_path(&target).expect("read should succeed");
        assert_eq!(loaded.as_deref(), Some(r#"{"version":2,"hotfix":"V3_1_1"}"#));
    }

    #[test]
    fn write_empty_or_whitespace_removes_bundle() {
        let dir = TempTestDir::new("remove");
        let target = resolve_bundle_path_in_dir(&dir.path);

        write_bundle_atomic(&target, r#"{"ok":true}"#).expect("initial write should succeed");
        assert!(target.exists());

        write_bundle_atomic(&target, "   \r\n\t ").expect("whitespace write should remove file");
        assert!(!target.exists());
        assert_eq!(
            read_bundle_at_path(&target).expect("read after delete should succeed"),
            None
        );
    }

    #[test]
    fn remove_nonexistent_bundle_is_idempotent() {
        let dir = TempTestDir::new("idempotent_delete");
        let target = resolve_bundle_path_in_dir(&dir.path);

        write_bundle_atomic(&target, "").expect("removing absent file should succeed");
        assert!(!target.exists());
    }
}
