use std::io::Write;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use tauri_plugin_opener::OpenerExt;

static TEMP_FILE_SEQ: AtomicU64 = AtomicU64::new(0);
const MAX_OPEN_FILE_BYTES: u64 = 10 * 1024 * 1024;

fn next_temp_file_path(prefix: &str, ext: &str) -> std::path::PathBuf {
    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let seq = TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    std::env::temp_dir().join(format!("{prefix}_{timestamp}_{pid}_{seq}.{ext}"))
}

fn sanitize_filename_stem(title: &str) -> String {
    let cleaned: String = title
        .chars()
        .map(|c| if c.is_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    if cleaned.is_empty() {
        "document".to_string()
    } else {
        cleaned
    }
}

fn inject_print_script(html_content: String) -> String {
    if html_content.contains("window.print()") {
        return html_content;
    }
    let script = "\n<script>window.addEventListener('load', function() { setTimeout(function() { window.focus(); window.print(); }, 350); });</script>\n";
    let lower = html_content.to_ascii_lowercase();
    if let Some(idx) = lower.rfind("</body>") {
        let mut out = String::with_capacity(html_content.len() + script.len());
        out.push_str(&html_content[..idx]);
        out.push_str(script);
        out.push_str(&html_content[idx..]);
        out
    } else if let Some(idx) = lower.rfind("</html>") {
        let mut out = String::with_capacity(html_content.len() + script.len());
        out.push_str(&html_content[..idx]);
        out.push_str(script);
        out.push_str(&html_content[idx..]);
        out
    } else {
        format!("{html_content}{script}")
    }
}

fn read_text_file_bounded(path: &std::path::Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if !meta.is_file() || meta.len() > MAX_OPEN_FILE_BYTES {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

fn find_typst_binary() -> Option<std::path::PathBuf> {
    if let Ok(path) = which::which("typst") {
        return Some(path);
    }
    // GUI apps launched from Finder on macOS do not inherit Homebrew PATH entries.
    for candidate in ["/opt/homebrew/bin/typst", "/usr/local/bin/typst"] {
        let p = std::path::Path::new(candidate);
        if p.is_file() {
            return Some(p.to_path_buf());
        }
    }
    None
}

#[tauri::command]
fn check_typst_available() -> bool {
    find_typst_binary().is_some()
}

#[tauri::command]
async fn compile_typst_pdf(typst_source: String) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let typst_bin = find_typst_binary().ok_or_else(|| {
            "Typst binary not found on PATH or standard Homebrew locations".to_string()
        })?;

        let mut child = Command::new(&typst_bin)
            .args(["compile", "-", "-"])
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to spawn typst binary: {e}"))?;

        let writer_handle = child.stdin.take().map(|mut stdin| {
            std::thread::spawn(move || stdin.write_all(typst_source.as_bytes()))
        });

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Typst execution failed: {e}"))?;

        if let Some(handle) = writer_handle {
            match handle.join() {
                Ok(Ok(())) => {}
                Ok(Err(e)) if !output.status.success() => {
                    let err_msg = String::from_utf8_lossy(&output.stderr);
                    return Err(format!("Typst compilation error ({e}): {err_msg}"));
                }
                Ok(Err(e)) => return Err(format!("Failed to write to typst stdin: {e}")),
                Err(_) => return Err("Typst stdin writer thread panicked".to_string()),
            }
        }

        if output.status.success() {
            Ok(output.stdout)
        } else {
            let err_msg = String::from_utf8_lossy(&output.stderr);
            Err(format!("Typst compilation error: {err_msg}"))
        }
    })
    .await
    .map_err(|e| format!("Typst worker task failed: {e}"))?
}

#[tauri::command]
async fn trigger_system_print(
    app: tauri::AppHandle,
    html_content: String,
    _title: String,
) -> Result<String, String> {
    let file_path = tauri::async_runtime::spawn_blocking(move || -> Result<std::path::PathBuf, String> {
        let path = next_temp_file_path("wildcat_print", "html");
        let final_html = inject_print_script(html_content);
        std::fs::write(&path, final_html)
            .map_err(|e| format!("Failed to write temporary print file: {e}"))?;
        Ok(path)
    })
    .await
    .map_err(|e| format!("Print file task failed: {e}"))??;

    let path_str = file_path.to_string_lossy().to_string();
    app.opener()
        .open_path(&path_str, None::<&str>)
        .map_err(|e| format!("Failed to launch system print viewer: {e}"))?;
    Ok(path_str)
}

#[tauri::command]
async fn trigger_system_pdf_print(
    app: tauri::AppHandle,
    pdf_data: Vec<u8>,
    title: String,
) -> Result<String, String> {
    let file_path = tauri::async_runtime::spawn_blocking(move || -> Result<std::path::PathBuf, String> {
        let clean_title = sanitize_filename_stem(&title);
        let prefix = format!("wildcat_{clean_title}");
        let path = next_temp_file_path(&prefix, "pdf");
        std::fs::write(&path, pdf_data)
            .map_err(|e| format!("Failed to write temporary PDF: {e}"))?;
        Ok(path)
    })
    .await
    .map_err(|e| format!("PDF file task failed: {e}"))??;

    let path_str = file_path.to_string_lossy().to_string();
    app.opener()
        .open_path(&path_str, None::<&str>)
        .map_err(|e| format!("Failed to launch PDF viewer: {e}"))?;
    Ok(path_str)
}

#[cfg(target_os = "macos")]
use tauri::{Emitter, Manager};

#[derive(Clone, serde::Serialize)]
pub struct OpenedFilePayload {
    pub name: String,
    pub path: String,
    pub content: String,
}

pub struct PendingOpenFile {
    pub payload: std::sync::Mutex<Option<OpenedFilePayload>>,
    pub frontend_ready: AtomicBool,
}

#[tauri::command]
fn get_pending_open_file(state: tauri::State<'_, PendingOpenFile>) -> Option<OpenedFilePayload> {
    state.frontend_ready.store(true, Ordering::SeqCst);
    let mut lock = state.payload.lock().ok()?;
    lock.take()
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.request_restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_file = std::env::args().nth(1).and_then(|arg| {
        let p = std::path::Path::new(&arg);
        let content = read_text_file_bounded(p)?;
        let name = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Cartridge File")
            .to_string();
        Some(OpenedFilePayload {
            name,
            path: arg,
            content,
        })
    });

    let pending_state = PendingOpenFile {
        payload: std::sync::Mutex::new(initial_file),
        frontend_ready: AtomicBool::new(false),
    };

    let app = tauri::Builder::default()
        .manage(pending_state)
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            check_typst_available,
            compile_typst_pdf,
            trigger_system_print,
            trigger_system_pdf_print,
            get_pending_open_file,
            restart_app
        ])
        .build(tauri::generate_context!())
        .expect("error while building Wildcat Studio");

    app.run(|_app_handle, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { ref urls } = _event {
            for url in urls {
                if let Ok(file_path) = url.to_file_path() {
                    let path_str = file_path.to_string_lossy().to_string();
                    let name = file_path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("Cartridge File")
                        .to_string();
                    if let Some(content) = read_text_file_bounded(&file_path) {
                        let payload = OpenedFilePayload {
                            name,
                            path: path_str,
                            content,
                        };
                        let ready = _app_handle
                            .try_state::<PendingOpenFile>()
                            .map(|state| {
                                if state.frontend_ready.load(Ordering::SeqCst) {
                                    true
                                } else {
                                    if let Ok(mut lock) = state.payload.lock() {
                                        *lock = Some(payload.clone());
                                    }
                                    false
                                }
                            })
                            .unwrap_or(false);
                        if ready {
                            let _ = _app_handle.emit("wildcat://open-file", &payload);
                        }
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_temp_file_paths_are_unique_and_have_extension() {
        let p1 = next_temp_file_path("wildcat_test", "pdf");
        let p2 = next_temp_file_path("wildcat_test", "pdf");
        assert_ne!(p1, p2);
        assert_eq!(p1.extension().and_then(|e| e.to_str()), Some("pdf"));
    }

    #[test]
    fn test_sanitize_filename_stem_strips_path_separators() {
        assert_eq!(sanitize_filename_stem(".308 Win / 7.62 NATO"), "_308_Win___7_62_NATO");
        assert_eq!(sanitize_filename_stem("6.5_CM-Reamer"), "6_5_CM-Reamer");
        assert_eq!(sanitize_filename_stem(""), "document");
    }

    #[test]
    fn test_inject_print_script_places_before_closing_body() {
        let html = "<!DOCTYPE html><html><body><p>Sheet</p></body></html>".to_string();
        let injected = inject_print_script(html);
        let script_idx = injected.find("<script>").expect("script injected");
        let body_idx = injected.rfind("</body>").expect("closing body present");
        assert!(script_idx < body_idx);

        // Idempotent when window.print() is already present
        let already = "<html><body><script>window.print()</script></body></html>".to_string();
        assert_eq!(inject_print_script(already.clone()), already);
    }
}
