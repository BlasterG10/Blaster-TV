//! Actualizador de Titan TV para Windows (sin dependencias de Tauri: se puede probar aparte).
//!
//! 1. `download`: baja el instalador NSIS de una versión publicada de este repositorio a la
//!    carpeta temporal, informando del progreso, y comprueba el tamaño.
//! 2. `install`: ejecuta el instalador en silencio (`/S /UPDATE /R`: sin ventanas, conserva datos y
//!    accesos directos y vuelve a abrir Titan TV al terminar). Si Windows exige elevación (UAC) se
//!    reintenta con `Start-Process -Verb RunAs`.
//!
//! Seguridad: sólo se descargan URLs `https://github.com/BlasterG10/Blaster-TV/releases/download/…`
//! (GitHub redirige a su CDN) y sólo se ejecutan archivos `.exe` que este módulo descargó.

use std::io::{Read, Write};
use std::path::PathBuf;
use std::time::Duration;

const ALLOWED_PREFIX: &str = "https://github.com/BlasterG10/Blaster-TV/releases/download/";
const ALLOWED_PAGE_PREFIX: &str = "https://github.com/BlasterG10/Blaster-TV/";
const DIR: &str = "TitanTV-update";

fn safe_name(name: &str) -> Option<String> {
    let ok = !name.is_empty()
        && name.len() <= 120
        && name.to_ascii_lowercase().ends_with(".exe")
        && !name.contains("..")
        && name.chars().all(|c| c.is_ascii_alphanumeric() || " ._-()".contains(c));
    if ok {
        Some(name.to_string())
    } else {
        None
    }
}

fn update_dir() -> PathBuf {
    std::env::temp_dir().join(DIR)
}

/// Descarga el instalador; `progress(hecho, total)` se llama como mucho ~5 veces por segundo.
pub fn download(url: &str, name: &str, expected: u64, mut progress: impl FnMut(u64, u64)) -> Result<String, String> {
    if !url.starts_with(ALLOWED_PREFIX) || url.len() > 1024 || url.chars().any(|c| c.is_control() || c == ' ') {
        return Err("Dirección de descarga no permitida".into());
    }
    let name = safe_name(name).ok_or("Nombre de instalador no válido")?;
    let dir = update_dir();
    std::fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear la carpeta temporal: {e}"))?;
    // Instaladores anteriores ya no sirven.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for f in rd.flatten() {
            let _ = std::fs::remove_file(f.path());
        }
    }
    let path = dir.join(&name);
    let part = dir.join(format!("{name}.part"));

    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(None::<Duration>)
        .redirect(reqwest::redirect::Policy::limited(10))
        .user_agent("TitanTV-Updater")
        .build()
        .map_err(|e| e.to_string())?;
    let mut resp = client.get(url).send().map_err(|e| format!("Sin conexión con GitHub: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("GitHub respondió HTTP {}", resp.status().as_u16()));
    }
    let total = resp.content_length().filter(|n| *n > 0).unwrap_or(expected);
    let mut file = std::fs::File::create(&part).map_err(|e| format!("No se pudo guardar el instalador: {e}"))?;
    let mut buf = vec![0u8; 64 * 1024];
    let mut done: u64 = 0;
    let mut last = std::time::Instant::now() - Duration::from_secs(1);
    loop {
        let n = resp.read(&mut buf).map_err(|e| format!("La descarga se interrumpió: {e}"))?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| format!("No se pudo guardar el instalador: {e}"))?;
        done += n as u64;
        if last.elapsed() >= Duration::from_millis(200) {
            progress(done, total);
            last = std::time::Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    progress(done, total);
    if expected > 0 && done != expected {
        let _ = std::fs::remove_file(&part);
        return Err(format!("Descarga incompleta ({done} de {expected} bytes)"));
    }
    std::fs::rename(&part, &path).map_err(|e| format!("No se pudo preparar el instalador: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

/// ¿La ruta es un instalador descargado por este módulo?
fn is_downloaded_installer(path: &str) -> bool {
    let p = PathBuf::from(path);
    match (p.parent(), p.file_name().and_then(|n| n.to_str())) {
        (Some(parent), Some(name)) => parent == update_dir() && safe_name(name).is_some() && p.is_file(),
        _ => false,
    }
}

/// Lanza el instalador en silencio y con relanzamiento. Devuelve Ok cuando ya está en marcha.
pub fn install(path: &str) -> Result<(), String> {
    if !is_downloaded_installer(path) {
        return Err("Instalador no válido".into());
    }
    #[cfg(not(target_os = "windows"))]
    {
        return Err("La instalación integrada sólo existe en Windows".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        let direct = std::process::Command::new(path)
            .args(["/S", "/UPDATE", "/R"])
            .creation_flags(DETACHED_PROCESS | CREATE_NO_WINDOW)
            .spawn();
        match direct {
            Ok(_) => Ok(()),
            Err(_) => {
                // Instalación "para todos los usuarios": hace falta elevar con UAC.
                let quoted = path.replace('\'', "''");
                let script = format!("Start-Process -FilePath '{quoted}' -ArgumentList '/S','/UPDATE','/R' -Verb RunAs");
                std::process::Command::new("powershell")
                    .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
                    .creation_flags(CREATE_NO_WINDOW)
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| format!("No se pudo iniciar el instalador: {e}"))
            }
        }
    }
}

/// Abre en el navegador una página de este repositorio (último recurso si falla la actualización).
pub fn open_page(url: &str) -> Result<(), String> {
    let ok = url.starts_with(ALLOWED_PAGE_PREFIX) && url.len() <= 1024 && !url.chars().any(|c| c.is_control() || c == '"' || c == ' ' || c == '&' || c == '^');
    if !ok {
        return Err("Enlace no permitido".into());
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .creation_flags(0x0800_0000)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("xdg-open").arg(url).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_foreign_urls_and_names() {
        assert!(download("https://evil.example/x.exe", "x.exe", 0, |_, _| {}).is_err());
        assert!(download("https://github.com/BlasterG10/Blaster-TV/releases/download/t/x.exe", "..\\x.exe", 0, |_, _| {}).is_err());
        assert!(download("https://github.com/BlasterG10/Blaster-TV/releases/download/t/x.exe", "x.msi", 0, |_, _| {}).is_err());
        assert!(safe_name("Titan TV_2.0.17_x64-setup.exe").is_some());
        assert!(!is_downloaded_installer("C:\\Windows\\System32\\cmd.exe"));
        assert!(open_page("https://example.com/").is_err());
    }
}
