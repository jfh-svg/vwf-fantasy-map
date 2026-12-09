use std::path::{Path, PathBuf};
use tauri::Manager;

/// Dossier « assets » placé à côté de l'exe (application portable : on dézippe les tampons à côté).
fn assets_dir() -> Option<PathBuf> {
  let dir = std::env::current_exe().ok()?.parent()?.join("assets");
  dir.is_dir().then_some(dir)
}

fn is_image(p: &Path) -> bool {
  matches!(
    p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref(),
    Some("png" | "webp" | "jpg" | "jpeg" | "svg")
  )
}

fn walk(root: &Path, dir: &Path, depth: u32, out: &mut Vec<String>) {
  let Ok(entries) = std::fs::read_dir(dir) else { return };
  for entry in entries.flatten() {
    let path = entry.path();
    if path.is_dir() {
      if depth < 6 {
        walk(root, &path, depth + 1, out);
      }
    } else if is_image(&path) {
      if let Ok(rel) = path.strip_prefix(root) {
        out.push(rel.to_string_lossy().replace('\\', "/"));
      }
    }
  }
}

#[derive(serde::Serialize)]
struct AssetFolder {
  /// Chemin absolu du dossier.
  root: String,
  /// Images trouvées, chemins relatifs (séparateur « / »).
  files: Vec<String>,
}

/// Liste les images du dossier « assets » voisin de l'exe (null s'il n'existe pas).
#[tauri::command]
fn scan_assets() -> Option<AssetFolder> {
  let root = assets_dir()?;
  let mut files = Vec::new();
  walk(&root, &root, 0, &mut files);
  files.sort();
  Some(AssetFolder { root: root.to_string_lossy().into_owned(), files })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .setup(|app| {
      // Les images du dossier « assets » sont servies à la page par le protocole asset://.
      if let Some(dir) = assets_dir() {
        app.asset_protocol_scope().allow_directory(&dir, true)?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![scan_assets])
    .run(tauri::generate_context!())
    .expect("impossible de lancer VWF Fantasy Map");
}
