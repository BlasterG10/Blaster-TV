mod proxy;
mod receive;

use serde::Serialize;

#[derive(Serialize)]
struct ProxyInfoDto {
    port: u16,
    token: String,
}

/// Puerto y token del proxy local, que el frontend usa para construir URLs.
#[tauri::command]
fn proxy_info() -> ProxyInfoDto {
    let p = proxy::start();
    ProxyInfoDto {
        port: p.port,
        token: p.token.clone(),
    }
}

/// Abre una URL en VLC (sólo escritorio). Útil para códecs que el WebView no
/// reproduce (HEVC, AC3, algunos MKV).
#[tauri::command]
fn open_in_vlc(url: String) -> Result<(), String> {
    // Sólo enlaces http/https: una lista maliciosa no puede pasar opciones a VLC
    // (p. ej. "--extraintf=…") ni abrir archivos locales.
    let ok = (url.starts_with("http://") || url.starts_with("https://"))
        && url.len() <= 4096
        && !url.chars().any(|c| c.is_control() || c == '"' || c == ' ');
    if !ok {
        return Err("Enlace no válido para VLC".into());
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = url;
        return Err("No disponible en móvil".into());
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        #[allow(unused_mut)]
        let mut candidates: Vec<String> = vec!["vlc".into()];
        #[cfg(target_os = "windows")]
        {
            candidates.insert(0, r"C:\Program Files\VideoLAN\VLC\vlc.exe".into());
            candidates.insert(1, r"C:\Program Files (x86)\VideoLAN\VLC\vlc.exe".into());
        }
        #[cfg(target_os = "macos")]
        candidates.insert(0, "/Applications/VLC.app/Contents/MacOS/VLC".into());

        for c in candidates {
            if std::process::Command::new(&c).arg(&url).spawn().is_ok() {
                return Ok(());
            }
        }
        Err("No se encontró VLC. Instálalo desde videolan.org".into())
    }
}

/// Abre una de las páginas de ayuda permitidas (sólo escritorio):
/// "hevc" → extensión gratuita de vídeo HEVC/H.265 de Microsoft Store; "vlc" → descarga de VLC.
#[tauri::command]
fn open_help(kind: String) -> Result<(), String> {
    let url = match kind.as_str() {
        "hevc" => "ms-windows-store://pdp/?ProductId=9N4WGH0Z6VHQ",
        "vlc" => "https://www.videolan.org/vlc/",
        _ => return Err("enlace no permitido".into()),
    };
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", url])
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = url;
        Err("Sólo disponible en Windows".into())
    }
}

/// Abre la recepción en la red local ("Recibir desde el teléfono").
#[tauri::command]
fn receive_start() -> Result<receive::ReceiveInfo, String> {
    receive::start()
}

/// Recoge lo enviado desde el teléfono (el frontend lo valida antes de guardarlo).
#[tauri::command]
fn receive_poll() -> receive::ReceivePoll {
    receive::poll()
}

/// Cierra la recepción y libera el puerto.
#[tauri::command]
fn receive_stop() {
    receive::stop()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    proxy::start();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![proxy_info, open_in_vlc, open_help, receive_start, receive_poll, receive_stop])
        .run(tauri::generate_context!())
        .expect("error al iniciar Titan TV");
}
