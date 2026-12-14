//! "Recibir desde el teléfono": servidor temporal en la red local para pasar cuentas al
//! televisor sin escribir con el mando.
//!
//! El televisor muestra `http://IP:PUERTO` y un PIN de 6 cifras. En el navegador del teléfono
//! se abre esa dirección, se escribe la cuenta (o se pega un código de copia) y se envía.
//!
//! Protecciones:
//!  - Sólo existe mientras la pantalla de recepción está abierta y como máximo 10 minutos.
//!  - PIN aleatorio de 6 cifras (generador del sistema). Al 5.º PIN incorrecto se cierra.
//!  - Comparación del PIN en tiempo constante.
//!  - Cabeceras ≤ 16 KB, cuerpo ≤ 2 MB, tiempo de lectura limitado, como mucho 10 envíos
//!    en cola, sólo JSON con un objeto, sin CORS (sólo la propia página puede enviar).
//!  - Nada se guarda en disco: el televisor recoge los envíos y los valida otra vez.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const LIFETIME: Duration = Duration::from_secs(600);
const MAX_ATTEMPTS: u32 = 5;
const MAX_HEADERS: usize = 16 * 1024;
const MAX_BODY: usize = 2 * 1024 * 1024;
const MAX_QUEUE: usize = 10;

struct Session {
    pin: String,
    port: u16,
    ip: String,
    started: Instant,
    attempts: u32,
    queue: Vec<String>,
    stop: Arc<AtomicBool>,
    closed_reason: Option<String>,
}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);

#[derive(serde::Serialize)]
pub struct ReceiveInfo {
    pub ip: String,
    pub port: u16,
    pub pin: String,
    pub expires_in: u64,
}

#[derive(serde::Serialize)]
pub struct ReceivePoll {
    pub active: bool,
    pub items: Vec<String>,
    pub reason: Option<String>,
}

fn random_pin() -> Result<String, String> {
    let mut b = [0u8; 4];
    getrandom::getrandom(&mut b).map_err(|e| format!("sin generador aleatorio: {e}"))?;
    Ok(format!("{:06}", u32::from_le_bytes(b) % 1_000_000))
}

/// IP de este equipo en la red local (no envía nada: sólo elige la interfaz de salida).
fn local_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("8.8.8.8:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .unwrap_or_else(|_| "IP-de-este-equipo".into())
}

fn ct_eq(a: &str, b: &str) -> bool {
    let (a, b) = (a.as_bytes(), b.as_bytes());
    if a.len() != b.len() {
        return false;
    }
    a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

pub fn start() -> Result<ReceiveInfo, String> {
    stop();
    // Puerto fácil de escribir si está libre; si no, uno cualquiera.
    let listener = [8765u16, 8766, 8767, 0]
        .iter()
        .find_map(|p| TcpListener::bind(("0.0.0.0", *p)).ok())
        .ok_or("no se pudo abrir el puerto de recepción")?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let pin = random_pin()?;
    let ip = local_ip();
    let stop_flag = Arc::new(AtomicBool::new(false));
    *SESSION.lock().unwrap() = Some(Session {
        pin: pin.clone(),
        port,
        ip: ip.clone(),
        started: Instant::now(),
        attempts: 0,
        queue: Vec::new(),
        stop: stop_flag.clone(),
        closed_reason: None,
    });
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    thread::spawn(move || {
        let t0 = Instant::now();
        while !stop_flag.load(Ordering::SeqCst) {
            if t0.elapsed() > LIFETIME {
                close("Se cerró por tiempo (10 minutos). Ábrelo otra vez si lo necesitas.");
                break;
            }
            match listener.accept() {
                Ok((conn, _)) => {
                    let _ = conn.set_nonblocking(false);
                    thread::spawn(move || handle(conn));
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => thread::sleep(Duration::from_millis(80)),
                Err(_) => thread::sleep(Duration::from_millis(200)),
            }
        }
        // Al salir del bucle el listener se libera y el puerto queda cerrado.
    });
    Ok(ReceiveInfo { ip, port, pin, expires_in: LIFETIME.as_secs() })
}

fn close(reason: &str) {
    if let Some(s) = SESSION.lock().unwrap().as_mut() {
        s.stop.store(true, Ordering::SeqCst);
        if s.closed_reason.is_none() {
            s.closed_reason = Some(reason.to_string());
        }
    }
}

pub fn stop() {
    if let Some(s) = SESSION.lock().unwrap().take() {
        s.stop.store(true, Ordering::SeqCst);
    }
}

pub fn poll() -> ReceivePoll {
    let mut g = SESSION.lock().unwrap();
    match g.as_mut() {
        None => ReceivePoll { active: false, items: vec![], reason: None },
        Some(s) => {
            let items = std::mem::take(&mut s.queue);
            let active = !s.stop.load(Ordering::SeqCst) && s.started.elapsed() <= LIFETIME;
            ReceivePoll { active, items, reason: s.closed_reason.clone() }
        }
    }
}

#[allow(dead_code)]
pub fn info() -> Option<(String, u16)> {
    SESSION.lock().unwrap().as_ref().map(|s| (s.ip.clone(), s.port))
}

fn respond(conn: &mut TcpStream, status: &str, ctype: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'\r\n\r\n",
        body.len()
    );
    let _ = conn.write_all(head.as_bytes());
    let _ = conn.write_all(body);
    let _ = conn.flush();
}

fn json(conn: &mut TcpStream, status: &str, ok: bool, msg: &str) {
    let body = serde_json::json!({ "ok": ok, "msg": msg }).to_string();
    respond(conn, status, "application/json; charset=utf-8", body.as_bytes());
}

fn handle(mut conn: TcpStream) {
    let _ = conn.set_read_timeout(Some(Duration::from_secs(10)));
    let _ = conn.set_write_timeout(Some(Duration::from_secs(10)));
    let mut reader = BufReader::new(match conn.try_clone() {
        Ok(c) => c,
        Err(_) => return,
    });
    // Cabeceras con límite de tamaño
    let mut head_len = 0usize;
    let mut first = String::new();
    if reader.read_line(&mut first).unwrap_or(0) == 0 {
        return;
    }
    head_len += first.len();
    let mut content_length = 0usize;
    let mut content_type = String::new();
    loop {
        let mut h = String::new();
        let n = reader.read_line(&mut h).unwrap_or(0);
        if n == 0 {
            return;
        }
        head_len += n;
        if head_len > MAX_HEADERS {
            return json(&mut conn, "431 Request Header Fields Too Large", false, "Cabeceras demasiado grandes");
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            let k = k.trim().to_ascii_lowercase();
            if k == "content-length" {
                content_length = v.trim().parse().unwrap_or(usize::MAX);
            } else if k == "content-type" {
                content_type = v.trim().to_ascii_lowercase();
            }
        }
    }
    let mut parts = first.split_whitespace();
    let method = parts.next().unwrap_or("");
    let path = parts.next().unwrap_or("/");

    match (method, path) {
        ("GET", "/") | ("GET", "/index.html") => respond(&mut conn, "200 OK", "text/html; charset=utf-8", PAGE.as_bytes()),
        ("POST", "/enviar") => {
            if content_length > MAX_BODY {
                return json(&mut conn, "413 Payload Too Large", false, "Demasiados datos");
            }
            if !content_type.starts_with("application/json") {
                return json(&mut conn, "415 Unsupported Media Type", false, "Formato no admitido");
            }
            let mut body = vec![0u8; content_length];
            if reader.read_exact(&mut body).is_err() {
                return json(&mut conn, "400 Bad Request", false, "Envío incompleto");
            }
            let v: serde_json::Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(_) => return json(&mut conn, "400 Bad Request", false, "Datos no válidos"),
            };
            let pin = v.get("pin").and_then(|p| p.as_str()).unwrap_or("").trim().to_string();
            let payload = match v.get("data") {
                Some(d) if d.is_object() => d.to_string(),
                _ => return json(&mut conn, "400 Bad Request", false, "Faltan los datos de la cuenta"),
            };
            let mut g = SESSION.lock().unwrap();
            let s = match g.as_mut() {
                Some(s) if !s.stop.load(Ordering::SeqCst) && s.started.elapsed() <= LIFETIME => s,
                _ => return json(&mut conn, "410 Gone", false, "La recepción ya se cerró en el televisor"),
            };
            if !ct_eq(&pin, &s.pin) {
                s.attempts += 1;
                if s.attempts >= MAX_ATTEMPTS {
                    s.stop.store(true, Ordering::SeqCst);
                    s.closed_reason = Some("Se cerró por seguridad: 5 PIN incorrectos.".into());
                    return json(&mut conn, "403 Forbidden", false, "PIN incorrecto. Por seguridad la recepción se cerró.");
                }
                return json(&mut conn, "403 Forbidden", false, &format!("PIN incorrecto (quedan {} intentos)", MAX_ATTEMPTS - s.attempts));
            }
            if s.queue.len() >= MAX_QUEUE {
                return json(&mut conn, "429 Too Many Requests", false, "Espera a que el televisor procese lo enviado");
            }
            s.queue.push(payload);
            json(&mut conn, "200 OK", true, "Enviado. Mira el televisor.")
        }
        _ => json(&mut conn, "404 Not Found", false, "No encontrado"),
    }
}

const PAGE: &str = r#"<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Titan TV · Enviar cuenta</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#000;color:#e3e3e3;padding:20px}
h1{font-size:22px;margin:4px 0 2px}h1 b{color:#a8c7fa}p{color:#9aa0a6;font-size:14px;margin:0 0 16px}
.card{background:#131416;border-radius:20px;padding:16px;margin-bottom:14px}
label{display:block;font-size:13px;color:#9aa0a6;margin:10px 0 4px}
input,textarea{width:100%;font-size:16px;padding:12px 14px;border-radius:12px;border:1px solid #2a2b2e;background:#1d1e21;color:#fff}
textarea{min-height:110px;font-family:ui-monospace,monospace;font-size:12px}
.tabs{display:flex;gap:6px;margin-bottom:6px;flex-wrap:wrap}.tabs button{flex:1;min-width:90px;padding:10px;border-radius:999px;border:0;background:#1d1e21;color:#c4c7c5;font-size:14px}
.tabs button.on{background:#004a77;color:#c2e7ff;font-weight:600}
.send{width:100%;padding:14px;border:0;border-radius:999px;background:#a8c7fa;color:#003258;font-size:16px;font-weight:600;margin-top:14px}
.msg{margin-top:12px;font-size:14px;min-height:20px}.ok{color:#81c995}.err{color:#f28b82}.hide{display:none}
.pin{letter-spacing:6px;font-size:22px;text-align:center}
</style></head><body>
<h1>Titan <b>TV</b></h1><p>Envía una cuenta al televisor sin escribir con el mando.</p>
<div class="card"><label for="pin">PIN que aparece en el televisor</label><input id="pin" class="pin" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></div>
<div class="card">
<div class="tabs"><button data-t="x" class="on">Cuenta Xtream</button><button data-t="m">Enlace o lista M3U</button><button data-t="c">Código de copia</button></div>
<div id="t-x"><label>Servidor</label><input id="server" placeholder="http://servidor.com:8080" autocapitalize="off" autocorrect="off">
<label>Usuario</label><input id="user" autocapitalize="off" autocorrect="off"><label>Contraseña</label><input id="pass" type="password">
<label>Nombre (opcional)</label><input id="name1"></div>
<div id="t-m" class="hide"><label>Enlace (lista .m3u o enlace get.php completo)</label><input id="url" placeholder="http://…" autocapitalize="off" autocorrect="off">
<label>Nombre (opcional)</label><input id="name2"></div>
<div id="t-c" class="hide"><label>Código de copia de seguridad (empieza por TITAN1:)</label><textarea id="code" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
<label>PIN de la copia (el que pusiste al crearla)</label><input id="codepin" type="password"></div>
<button class="send" id="send">Enviar al televisor</button><div class="msg" id="msg"></div></div>
<script>
var t="x";document.querySelectorAll(".tabs button").forEach(function(b){b.onclick=function(){t=b.dataset.t;document.querySelectorAll(".tabs button").forEach(function(o){o.classList.toggle("on",o===b)});["x","m","c"].forEach(function(k){document.getElementById("t-"+k).classList.toggle("hide",k!==t)})}});
function v(id){return document.getElementById(id).value}
document.getElementById("send").onclick=function(){var m=document.getElementById("msg");m.className="msg";m.textContent="Enviando…";
var d=t==="x"?{type:"fields",kind:"xtream",server:v("server"),username:v("user"),password:v("pass"),name:v("name1")}:t==="m"?{type:"fields",kind:"url",url:v("url"),name:v("name2")}:{type:"code",code:v("code"),codePin:v("codepin")};
fetch("/enviar",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pin:v("pin"),data:d})}).then(function(r){return r.json()}).then(function(j){m.className="msg "+(j.ok?"ok":"err");m.textContent=j.msg;if(j.ok&&t!=="c"){["pass","user","server","url"].forEach(function(i){document.getElementById(i).value=""})}}).catch(function(){m.className="msg err";m.textContent="No se pudo conectar con el televisor. ¿Estáis en la misma red Wi-Fi?"})};
</script></body></html>"#;

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn post(port: u16, body: &str) -> String {
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let req = format!("POST /enviar HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}", body.len(), body);
        c.write_all(req.as_bytes()).unwrap();
        let mut out = String::new();
        c.read_to_string(&mut out).unwrap();
        out
    }

    #[test]
    fn receive_flow_and_lockout() {
        let info = start().unwrap();
        assert_eq!(info.pin.len(), 6);
        // Página
        let mut c = TcpStream::connect(("127.0.0.1", info.port)).unwrap();
        c.write_all(b"GET / HTTP/1.1\r\nHost: x\r\n\r\n").unwrap();
        let mut page = String::new();
        c.read_to_string(&mut page).unwrap();
        assert!(page.contains("Enviar al televisor") && page.contains("Content-Security-Policy"));
        // PIN correcto
        let ok = post(info.port, &format!(r#"{{"pin":"{}","data":{{"type":"fields","kind":"xtream","server":"http://a.b","username":"u","password":"p"}}}}"#, info.pin));
        assert!(ok.starts_with("HTTP/1.1 200"), "{ok}");
        let p = poll();
        assert!(p.active && p.items.len() == 1 && p.items[0].contains("a.b"));
        // Datos que no son objeto
        let bad = post(info.port, &format!(r#"{{"pin":"{}","data":"x"}}"#, info.pin));
        assert!(bad.starts_with("HTTP/1.1 400"));
        // 5 PIN incorrectos → se cierra
        let wrong = if info.pin == "000000" { "111111" } else { "000000" };
        for i in 0..5 {
            let r = post(info.port, &format!(r#"{{"pin":"{wrong}","data":{{}}}}"#));
            assert!(r.starts_with("HTTP/1.1 403"), "intento {i}: {r}");
        }
        let p = poll();
        assert!(!p.active && p.reason.unwrap().contains("seguridad"));
        std::thread::sleep(Duration::from_millis(400));
        // El puerto ya está cerrado: ni con el PIN correcto se puede enviar.
        assert!(TcpStream::connect(("127.0.0.1", info.port)).is_err(), "el puerto sigue abierto");
        stop();
    }

    #[test]
    fn constant_time_compare() {
        assert!(ct_eq("123456", "123456"));
        assert!(!ct_eq("123456", "123457"));
        assert!(!ct_eq("12345", "123456"));
    }
}
