//! Proxy HTTP local de Titan TV.
//!
//! Los servidores IPTV casi nunca envían cabeceras CORS, así que el WebView no
//! puede leer listas, APIs Xtream ni segmentos HLS directamente. Este proxy
//! escucha sólo en 127.0.0.1 (puerto aleatorio + token secreto), reenvía la
//! petición con un User-Agent de reproductor y añade cabeceras CORS.
//!
//! Formato de URL:
//!   http://127.0.0.1:{puerto}/{token}/{opts}/{esquema}/{host[:puerto]}/{ruta}?{query}
//! `opts` es "-" o JSON en base64url: {"ua": "...", "ref": "...", "raw": true}
//!
//! Las listas HLS (#EXT-X-...) se reescriben para que cada segmento, clave o
//! variante también pase por el proxy, resolviendo rutas relativas contra la
//! URL final (después de redirecciones).
//!
//! Servidor HTTP propio (un hilo por conexión, "Connection: close") para que
//! las emisiones en directo largas nunca bloqueen otras peticiones.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde::Deserialize;
use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::OnceLock;
use std::thread;
use std::time::Duration;
use url::Url;

const DEFAULT_UA: &str = "VLC/3.0.21 LibVLC/3.0.21";

pub struct ProxyInfo {
    pub port: u16,
    pub token: String,
}

static INFO: OnceLock<ProxyInfo> = OnceLock::new();

#[derive(Deserialize, Default)]
struct Opts {
    ua: Option<String>,
    #[serde(rename = "ref")]
    referer: Option<String>,
    raw: Option<bool>,
}

fn gen_token() -> String {
    let mut out = String::new();
    for _ in 0..2 {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0),
        );
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

pub fn start() -> &'static ProxyInfo {
    INFO.get_or_init(|| {
        let listener = TcpListener::bind("127.0.0.1:0").expect("no se pudo abrir el proxy local");
        let port = listener.local_addr().expect("dirección del proxy").port();
        let token = gen_token();
        let client = reqwest::blocking::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .timeout(None::<Duration>) // las emisiones en directo no terminan
            .danger_accept_invalid_certs(true) // muchos paneles IPTV usan certificados caducados
            .redirect(reqwest::redirect::Policy::limited(10))
            .tcp_nodelay(true) // sin esperar a juntar paquetes: el primer byte llega antes
            .pool_max_idle_per_host(16) // reutiliza conexiones al servidor (segmentos HLS seguidos)
            .pool_idle_timeout(Duration::from_secs(60))
            .build()
            .expect("cliente HTTP");
        let tok = token.clone();
        thread::spawn(move || {
            for conn in listener.incoming().flatten() {
                let c = client.clone();
                let t = tok.clone();
                thread::spawn(move || {
                    let _ = conn.set_nodelay(true);
                    if let Some(req) = read_request(&conn) {
                        handle(req, conn, &c, &t, port);
                    }
                });
            }
        });
        ProxyInfo { port, token }
    })
}

/// Petición HTTP/1.1 mínima (una por conexión).
struct Req {
    method: String,
    url: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

fn read_request(conn: &TcpStream) -> Option<Req> {
    let _ = conn.set_read_timeout(Some(Duration::from_secs(30)));
    let mut r = BufReader::new(conn);
    let mut line = String::new();
    r.read_line(&mut line).ok()?;
    let mut it = line.split_whitespace();
    let method = it.next()?.to_string();
    let url = it.next()?.to_string();
    if line.len() > 16 * 1024 {
        return None;
    }
    let mut headers = Vec::new();
    let mut head_len = line.len();
    loop {
        let mut h = String::new();
        let n = r.read_line(&mut h).ok()?;
        if n == 0 {
            break;
        }
        // Límite de cabeceras: 64 KB y 100 líneas (evita agotar memoria con peticiones enormes).
        head_len += n;
        if head_len > 64 * 1024 || headers.len() > 100 {
            return None;
        }
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
    }
    let len = headers
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("content-length"))
        .and_then(|(_, v)| v.parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = vec![0u8; len.min(10 * 1024 * 1024)];
    if !body.is_empty() {
        r.read_exact(&mut body).ok()?;
    }
    let _ = conn.set_read_timeout(None);
    Some(Req { method, url, headers, body })
}

const CORS: &str = "Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: *\r\nAccess-Control-Allow-Methods: GET, HEAD, POST, OPTIONS\r\nAccess-Control-Expose-Headers: Content-Length, Content-Range, Content-Type, Accept-Ranges\r\n";

fn reason(s: u16) -> &'static str {
    match s {
        200 => "OK",
        204 => "No Content",
        206 => "Partial Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        416 => "Range Not Satisfiable",
        502 => "Bad Gateway",
        _ => "Status",
    }
}

fn write_head(conn: &mut TcpStream, status: u16, extra: &[(String, String)], len: Option<u64>) -> std::io::Result<()> {
    let mut h = format!("HTTP/1.1 {} {}\r\n{}Connection: close\r\nCache-Control: no-store\r\n", status, reason(status), CORS);
    for (k, v) in extra {
        h.push_str(&format!("{}: {}\r\n", k, v));
    }
    if let Some(l) = len {
        h.push_str(&format!("Content-Length: {}\r\n", l));
    }
    h.push_str("\r\n");
    conn.write_all(h.as_bytes())
}

fn fail(mut conn: TcpStream, code: u16, msg: &str) {
    let b = msg.as_bytes();
    let _ = write_head(&mut conn, code, &[("Content-Type".into(), "text/plain; charset=utf-8".into())], Some(b.len() as u64));
    let _ = conn.write_all(b);
}

/// Convierte una URL absoluta en su versión a través del proxy.
fn proxify(u: &Url, port: u16, token: &str, opts: &str) -> String {
    let host = match u.port() {
        Some(p) => format!("{}:{}", u.host_str().unwrap_or(""), p),
        None => u.host_str().unwrap_or("").to_string(),
    };
    let mut s = format!(
        "http://127.0.0.1:{}/{}/{}/{}/{}{}",
        port,
        token,
        opts,
        u.scheme(),
        host,
        u.path()
    );
    if let Some(q) = u.query() {
        s.push('?');
        s.push_str(q);
    }
    s
}

fn rewrite_hls(body: &str, base: &Url, port: u16, token: &str, opts: &str) -> String {
    let mut out = String::with_capacity(body.len() + 1024);
    for line in body.lines() {
        let t = line.trim();
        if t.is_empty() {
            out.push('\n');
            continue;
        }
        if !t.starts_with('#') {
            match base.join(t) {
                Ok(abs) => out.push_str(&proxify(&abs, port, token, opts)),
                Err(_) => out.push_str(t),
            }
        } else if let Some(start) = t.find("URI=\"") {
            let rest = &t[start + 5..];
            if let Some(end) = rest.find('"') {
                let uri = &rest[..end];
                let replaced = match base.join(uri) {
                    Ok(abs) => proxify(&abs, port, token, opts),
                    Err(_) => uri.to_string(),
                };
                out.push_str(&t[..start + 5]);
                out.push_str(&replaced);
                out.push_str(&rest[end..]);
            } else {
                out.push_str(t);
            }
        } else {
            out.push_str(t);
        }
        out.push('\n');
    }
    out
}

fn handle(req: Req, mut conn: TcpStream, client: &reqwest::blocking::Client, token: &str, port: u16) {
    if req.method == "OPTIONS" {
        let _ = write_head(&mut conn, 204, &[], Some(0));
        return;
    }

    let (path, query) = match req.url.split_once('?') {
        Some((p, q)) => (p.to_string(), Some(q.to_string())),
        None => (req.url.clone(), None),
    };
    let mut parts = path.trim_start_matches('/').splitn(5, '/');
    let (tok, opts_s, scheme, host, rest) = (
        parts.next().unwrap_or(""),
        parts.next().unwrap_or("-").to_string(),
        parts.next().unwrap_or(""),
        parts.next().unwrap_or(""),
        parts.next().unwrap_or(""),
    );
    if tok != token {
        return fail(conn, 403, "token inválido");
    }
    if scheme != "http" && scheme != "https" {
        return fail(conn, 400, "esquema no soportado");
    }
    // El proxy no puede llamarse a sí mismo (bucle) y el host debe ser un nombre/IP normal.
    let host_l = host.to_ascii_lowercase();
    if host_l.is_empty()
        || host_l.contains('@')
        || !host_l.chars().all(|c| c.is_ascii_alphanumeric() || ".-:[]_".contains(c))
        || host_l == format!("127.0.0.1:{port}")
        || host_l == format!("localhost:{port}")
    {
        return fail(conn, 400, "destino no permitido");
    }
    let mut target = format!("{}://{}/{}", scheme, host, rest);
    if let Some(q) = &query {
        target.push('?');
        target.push_str(q);
    }

    let opts: Opts = if opts_s == "-" {
        Opts::default()
    } else {
        URL_SAFE_NO_PAD
            .decode(opts_s.as_bytes())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    };

    let method = match req.method.as_str() {
        "POST" => reqwest::Method::POST,
        "HEAD" => reqwest::Method::HEAD,
        _ => reqwest::Method::GET,
    };
    let is_post = method == reqwest::Method::POST;
    let mut rb = client
        .request(method, &target)
        .header("User-Agent", opts.ua.clone().unwrap_or_else(|| DEFAULT_UA.to_string()));
    if let Some(r) = &opts.referer {
        rb = rb.header("Referer", r);
    }
    for (k, v) in &req.headers {
        let name = k.to_ascii_lowercase();
        if matches!(name.as_str(), "range" | "content-type" | "authorization" | "x-emby-authorization" | "accept") {
            rb = rb.header(k.as_str(), v.as_str());
        }
    }
    if is_post {
        rb = rb.body(req.body);
    }

    let mut resp = match rb.send() {
        Ok(r) => r,
        Err(e) => return fail(conn, 502, &format!("error de conexión: {e}")),
    };

    let status = resp.status().as_u16();
    let final_url = resp.url().clone();
    let ctype = resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let looks_hls = ctype.contains("mpegurl") || final_url.path().ends_with(".m3u8") || target.contains(".m3u8");

    if looks_hls && !opts.raw.unwrap_or(false) {
        let text = resp.text().unwrap_or_default();
        let body = if text.contains("#EXT-X-") {
            rewrite_hls(&text, &final_url, port, token, &opts_s)
        } else {
            text
        };
        let b = body.as_bytes();
        let _ = write_head(&mut conn, status, &[("Content-Type".into(), "application/vnd.apple.mpegurl".into())], Some(b.len() as u64));
        let _ = conn.write_all(b);
        return;
    }

    let mut extra = Vec::new();
    for name in ["content-type", "content-range", "accept-ranges"] {
        if let Some(v) = resp.headers().get(name).and_then(|v| v.to_str().ok()) {
            extra.push((name.to_string(), v.to_string()));
        }
    }
    let len = resp.content_length();
    if write_head(&mut conn, status, &extra, len).is_err() {
        return;
    }
    // Copia en streaming con bloques de 64 KB (std::io::copy usa 8 KB: 8 veces más llamadas).
    // Cada bloque se entrega en cuanto llega, para que el vídeo arranque sin esperar.
    // Si el reproductor cierra (cambio de canal) la escritura falla y se corta aquí.
    let mut buf = vec![0u8; 64 * 1024];
    loop {
        match resp.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                if conn.write_all(&buf[..n]).is_err() {
                    break;
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(_) => break,
        }
    }
    let _ = conn.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_relative_segments_against_final_url() {
        let base = Url::parse("http://cdn.example.com:8080/hls/index.m3u8?token=abc").unwrap();
        let body = "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"key.bin\"\nseg0.ts\n/abs/seg1.ts\nhttps://other.net/x.ts\n";
        let out = rewrite_hls(body, &base, 4000, "tok", "-");
        assert!(out.contains("URI=\"http://127.0.0.1:4000/tok/-/http/cdn.example.com:8080/hls/key.bin\""));
        assert!(out.contains("http://127.0.0.1:4000/tok/-/http/cdn.example.com:8080/hls/seg0.ts"));
        assert!(out.contains("http://127.0.0.1:4000/tok/-/http/cdn.example.com:8080/abs/seg1.ts"));
        assert!(out.contains("http://127.0.0.1:4000/tok/-/https/other.net/x.ts"));
    }

    /// Requiere el servidor de prueba en 127.0.0.1:8099 (se ignora por defecto).
    #[test]
    #[ignore]
    fn end_to_end_with_mock_server() {
        let p = start();
        let base = format!("http://127.0.0.1:{}/{}/-/http/127.0.0.1:8099", p.port, p.token);
        let c = reqwest::blocking::Client::new();
        // 1) Redirección de balanceador + reescritura HLS
        let r = c.get(format!("{base}/live/u/p/1.m3u8")).send().unwrap();
        assert_eq!(r.headers()["access-control-allow-origin"], "*");
        let txt = r.text().unwrap();
        assert!(txt.contains(&format!("127.0.0.1:{}/{}/-/http/127.0.0.1:8099/hls/index0.ts", p.port, p.token)), "{txt}");
        // 2) Segmento a través del proxy
        let seg = c.get(format!("{base}/hls/index0.ts")).send().unwrap();
        assert!(seg.status().is_success());
        assert!(seg.bytes().unwrap().len() > 1000);
        // 3) Range para VOD
        let rg = c.get(format!("{base}/vod/movie.mp4")).header("Range", "bytes=0-99").send().unwrap();
        assert!(rg.status().is_success());
        // 4) Token incorrecto
        let bad = c.get(format!("http://127.0.0.1:{}/malo/-/http/127.0.0.1:8099/list.m3u", p.port)).send().unwrap();
        assert_eq!(bad.status().as_u16(), 403);
        // 5) Lista M3U de canales: no se reescribe (raw)
        let raw_opts = URL_SAFE_NO_PAD.encode(br#"{"raw":true}"#);
        let m = c.get(format!("http://127.0.0.1:{}/{}/{}/http/127.0.0.1:8099/list.m3u", p.port, p.token, raw_opts)).send().unwrap().text().unwrap();
        assert!(m.contains("http://127.0.0.1:8099/live/u/p/1.m3u8"));
    }
}
