use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::{SinkExt, StreamExt};
use reqwest::{header, Client};
use serde_json::{json, Value};
use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{ipc::Channel, State};
use tokio::{sync::mpsc, time::timeout};
use tokio_tungstenite::{
    connect_async,
    tungstenite::{client::IntoClientRequest, Message},
};

const HOSTS: [&str; 2] = [
    "yopstojmehel.yopstojmehel.workers.dev",
    "yopstojmehel.pages.dev",
];
const OFFLINE: &str = "Нет связи с сервером. Проверь подключение.";
type Pipe = (u32, mpsc::Sender<String>);

fn public_answers(doc: &Value) -> Vec<std::net::SocketAddr> {
    if doc["Status"] != 0 || doc["TC"] == true {
        return vec![];
    }
    let mut addrs: Vec<std::net::SocketAddr> = doc["Answer"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|a| a["type"] == 1)
        .filter_map(|a| a["data"].as_str()?.parse::<std::net::Ipv4Addr>().ok())
        .filter(|ip| {
            !ip.is_private()
                && !ip.is_loopback()
                && !ip.is_link_local()
                && !ip.is_documentation()
                && ip.octets()[0] > 0
                && ip.octets()[0] < 224
                && !(ip.octets()[0] == 100 && (64..128).contains(&ip.octets()[1]))
        })
        .take(2)
        .map(|ip| std::net::SocketAddr::new(ip.into(), 443))
        .collect();
    for a in doc["Answer"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|a| a["type"] == 28)
        .take(4)
    {
        if let Some(ip) = a["data"]
            .as_str()
            .and_then(|v| v.parse::<std::net::Ipv6Addr>().ok())
        {
            if ip.octets()[0] & 0xe0 == 0x20 && ip.segments()[0..2] != [0x2001, 0xdb8] {
                addrs.push(std::net::SocketAddr::new(ip.into(), 443));
            }
        }
    }
    addrs
}

fn transport_error(err: &reqwest::Error) -> &'static str {
    use std::error::Error;
    if err.is_timeout() {
        return "истекло время ожидания";
    }
    let mut source = err.source();
    while let Some(cause) = source {
        let detail = cause.to_string().to_lowercase();
        if ["dns", "11001", "11004", "lookup address"]
            .iter()
            .any(|key| detail.contains(key))
        {
            return "DNS — адрес не найден";
        }
        if [
            "certificate",
            "сертифик",
            "tls",
            "schannel",
            "0x8009",
            "0x800b",
        ]
        .iter()
        .any(|key| detail.contains(key))
        {
            return "ошибка защищённого соединения TLS";
        }
        source = cause.source();
    }
    if err.is_connect() {
        "соединение не установлено"
    } else {
        "ответ прерван"
    }
}

pub struct Network {
    client: Client,
    routes: Mutex<[Option<(Client, std::net::SocketAddr)>; 2]>,
    host: AtomicUsize,
    token: Mutex<String>,
    socket: Mutex<Option<Pipe>>,
}

fn vault() -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("YopsToJmehel", "session")
}

impl Network {
    pub fn new() -> Self {
        let token = vault().and_then(|v| v.get_password()).unwrap_or_default();
        Self {
            client: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(14))
                .build()
                .expect("TLS"),
            routes: Mutex::new([None, None]),
            host: AtomicUsize::new(0),
            token: Mutex::new(token),
            socket: Mutex::new(None),
        }
    }
    fn cookie(&self) -> String {
        format!("yj={}", self.token.lock().unwrap())
    }
    fn route(&self, idx: usize) -> (Client, Option<std::net::SocketAddr>) {
        self.routes.lock().unwrap()[idx]
            .clone()
            .map(|(c, a)| (c, Some(a)))
            .unwrap_or_else(|| (self.client.clone(), None))
    }
    async fn protected_probe(&self, idx: usize) -> Result<Value, String> {
        let host = HOSTS[idx];
        let dns = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .resolve_to_addrs(
                "dns.google",
                &[
                    "8.8.8.8:443".parse().unwrap(),
                    "8.8.4.4:443".parse().unwrap(),
                ],
            )
            .timeout(Duration::from_secs(5))
            .build()
            .map_err(|_| OFFLINE)?;
        let query = |kind: &'static str| {
            let req = dns.get(format!(
                "https://dns.google/resolve?name={host}&type={kind}"
            ));
            async move {
                let res = req.send().await.ok()?.error_for_status().ok()?;
                Some(public_answers(&res.json::<Value>().await.ok()?))
            }
        };
        let (v4, v6) = tokio::join!(query("A"), query("AAAA"));
        if v4.is_none() && v6.is_none() {
            return Err("DNS через HTTPS недоступен".into());
        }
        let (v4, v6) = (v4.unwrap_or_default(), v6.unwrap_or_default());
        let mut probes = futures_util::stream::FuturesUnordered::new();
        for (i, addr) in (0..4)
            .flat_map(|i| [v4.get(i), v6.get(i)])
            .flatten()
            .copied()
            .enumerate()
        {
            probes.push(async move {
                tokio::time::sleep(Duration::from_millis(i as u64 * 450)).await;
                let client = Client::builder()
                    .redirect(reqwest::redirect::Policy::none())
                    .timeout(Duration::from_secs(14))
                    .resolve(host, addr)
                    .build()
                    .map_err(|_| OFFLINE.to_string())?;
                let state = timeout(Duration::from_secs(8), self.check_host(idx, &client))
                    .await
                    .map_err(|_| "тайм-аут HTTPS".to_string())??;
                Ok::<_, String>((state, client, addr))
            });
        }
        let mut last = "Нет адресов DNS".to_string();
        while let Some(result) = probes.next().await {
            match result {
                Ok((mut state, client, addr)) => {
                    self.routes.lock().unwrap()[idx] = Some((client, addr));
                    state["secureDns"] = json!(true);
                    state["family"] = json!(if addr.is_ipv6() { "IPv6" } else { "IPv4" });
                    return Ok(state);
                }
                Err(e) => last = e,
            }
        }
        Err(last)
    }
    async fn probe(&self, idx: usize) -> Result<Value, String> {
        let normal = self.check_host(idx, &self.client);
        tokio::pin!(normal);
        let result = tokio::select! {
            r=&mut normal=>r,
            _=tokio::time::sleep(Duration::from_secs(3))=>{
                let alt=self.protected_probe(idx);
                tokio::pin!(alt);
                tokio::select!{
                    r=&mut normal=>match r{ Ok(s)=>Ok(s),Err(e)=>return alt.await.map_err(|b|format!("{e} · {b}")) },
                    r=&mut alt=>match r{Ok(s)=>return Ok(s),Err(b)=>normal.await.map_err(|e|format!("{e} · {b}"))}
                }
            }
        };
        match result {
            Ok(state) => {
                self.routes.lock().unwrap()[idx] = None;
                Ok(state)
            }
            Err(e) if !e.starts_with("HTTP ") && !e.contains('·') => self
                .protected_probe(idx)
                .await
                .map_err(|b| format!("{e} · {b}")),
            Err(e) => Err(e),
        }
    }
    async fn check_host(&self, idx: usize, client: &Client) -> Result<Value, String> {
        let origin = format!("https://{}", HOSTS[idx]);
        let res = client
            .get(format!("{origin}/api/me"))
            .header(header::COOKIE, self.cookie())
            .header(header::ORIGIN, &origin)
            .timeout(Duration::from_secs(18))
            .send()
            .await
            .map_err(|e| transport_error(&e))?;
        if !res.status().is_success() {
            return Err(format!("HTTP {}", res.status().as_u16()));
        }
        let mut state: Value = res
            .json()
            .await
            .map_err(|_| "неполный или неожиданный ответ")?;
        if !state["mode"].is_string() {
            return Err("нет данных сервера".into());
        }
        state["origin"] = json!(origin);
        state["route"] = json!(idx);
        Ok(state)
    }

    async fn connect_route(&self, first: usize) -> Result<Value, String> {
        let primary = self.probe(first);
        let backup = async {
            tokio::time::sleep(Duration::from_millis(850)).await;
            self.probe(1 - first).await
        };
        tokio::pin!(primary, backup);
        let state = tokio::select! {
            result = &mut primary => match result {
                Ok(v) => v,
                Err(a) => backup.await.map_err(|b|format!("{} — {a}\n{} — {b}", HOSTS[first], HOSTS[1-first]))?,
            },
            result = &mut backup => match result {
                Ok(v) => v,
                Err(b) => primary.await.map_err(|a|format!("{} — {a}\n{} — {b}", HOSTS[first], HOSTS[1-first]))?,
            },
        };
        self.host
            .store(state["route"].as_u64().unwrap() as usize, Ordering::Relaxed);
        Ok(state)
    }
    pub async fn image(&self, path: &str) -> Option<(String, Vec<u8>)> {
        let id = path.strip_prefix("/api/img/")?;
        if id.len() > 90 || !id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
            return None;
        }
        let idx = self.host.load(Ordering::Relaxed);
        let url = format!("https://{}{}", HOSTS[idx], path);
        let res = self
            .route(idx)
            .0
            .get(url)
            .timeout(Duration::from_secs(90))
            .header(header::COOKIE, self.cookie())
            .send()
            .await
            .ok()?;
        let mime = res
            .headers()
            .get(header::CONTENT_TYPE)?
            .to_str()
            .ok()?
            .to_string();
        if !matches!(
            mime.as_str(),
            "image/png"
                | "image/jpeg"
                | "image/gif"
                | "image/webp"
                | "audio/mpeg"
                | "audio/wav"
                | "audio/ogg"
                | "audio/webm"
                | "audio/mp4"
                | "video/mp4"
                | "video/webm"
        ) {
            return None;
        }
        Some((mime, res.bytes().await.ok()?.to_vec()))
    }
}

#[tauri::command]
pub async fn api(
    net: State<'_, Arc<Network>>,
    path: String,
    data: Value,
    preferred: Option<usize>,
) -> Result<Value, String> {
    let read = path == "me";
    if !matches!(
        path.as_str(),
        "me" | "auth" | "profile" | "recovery" | "upload" | "logout" | "poll"
    ) {
        return Err("Недоступный запрос".into());
    }
    let first = preferred
        .filter(|i| *i < 2)
        .unwrap_or_else(|| net.host.load(Ordering::Relaxed));
    if read {
        return net.connect_route(first).await;
    }
    let origin = format!("https://{}", HOSTS[first]);
    let url = format!("{}/api/{}", origin, path);
    let req = if path == "upload" {
        let bytes = STANDARD
            .decode(data["bytes"].as_str().unwrap_or(""))
            .map_err(|_| "Ошибка файла")?;
        net.route(first)
            .0
            .post(url)
            .timeout(Duration::from_secs(90))
            .header(header::CONTENT_TYPE, data["mime"].as_str().unwrap_or(""))
            .body(bytes)
    } else {
        net.route(first)
            .0
            .post(url)
            .timeout(Duration::from_secs(
                if path == "poll" && data["op"] == "read" {
                    32
                } else {
                    14
                },
            ))
            .json(&data)
    };
    let res = req
        .header(header::ORIGIN, &origin)
        .header(header::COOKIE, net.cookie())
        .send()
        .await
        .map_err(|e| format!("{} — {}", HOSTS[first], transport_error(&e)))?;
    let ok = res.status().is_success();
    let token = res
        .headers()
        .get(header::SET_COOKIE)
        .and_then(|s| s.to_str().ok())
        .and_then(|s| s.strip_prefix("yj="))
        .and_then(|s| s.split(';').next())
        .map(str::to_string);
    let status = res.status();
    let result = res
        .json::<Value>()
        .await
        .map_err(|_| format!("{} — HTTP {status}, неожиданный ответ", HOSTS[first]))?;
    if !ok {
        return Err(result["error"].as_str().unwrap_or("Ошибка сервера").into());
    }
    if path == "auth" {
        let value = token
            .filter(|s| !s.is_empty())
            .ok_or("Сервер не подтвердил вход")?;
        vault()
            .and_then(|v| v.set_password(&value))
            .map_err(|_| "Не удалось сохранить сеанс Windows")?;
        *net.token.lock().unwrap() = value;
    } else if path == "logout" {
        net.token.lock().unwrap().clear();
        let _ = vault().and_then(|v| v.delete_credential());
    }
    Ok(result)
}

#[tauri::command]
pub fn send_frame(net: State<'_, Arc<Network>>, id: u32, body: String) -> Result<(), String> {
    let lock = net.socket.lock().unwrap();
    let (_, tx) = lock.as_ref().filter(|(n, _)| *n == id).ok_or(OFFLINE)?;
    tx.try_send(body).map_err(|_| OFFLINE.to_string())
}

#[tauri::command]
pub fn disconnect(net: State<'_, Arc<Network>>, id: u32) {
    let mut pipe = net.socket.lock().unwrap();
    if pipe.as_ref().is_some_and(|(n, _)| *n == id) {
        *pipe = None;
    }
}

#[tauri::command]
pub async fn socket(
    net: State<'_, Arc<Network>>,
    id: u32,
    events: Channel<Value>,
) -> Result<(), String> {
    let idx = net.host.load(Ordering::Relaxed);
    let host = HOSTS[idx];
    let address = net.route(idx).1;
    let mut request = format!("wss://{}/api/ws", host)
        .into_client_request()
        .map_err(|_| OFFLINE)?;
    request
        .headers_mut()
        .insert("Origin", format!("https://{}", host).parse().unwrap());
    request
        .headers_mut()
        .insert("Cookie", net.cookie().parse().map_err(|_| OFFLINE)?);
    let (tx, mut rx) = mpsc::channel::<String>(256);
    *net.socket.lock().unwrap() = Some((id, tx));
    let connection = timeout(Duration::from_secs(21), async move {
        if let Some(addr) = address {
            let stream = tokio::net::TcpStream::connect(addr).await?;
            tokio_tungstenite::client_async_tls(request, stream).await
        } else {
            connect_async(request).await
        }
    })
    .await;
    if let Ok(Ok((mut ws, _))) = connection {
        loop {
            tokio::select! {
                packet=rx.recv()=>match packet {
                    Some(text)=>if !matches!(timeout(Duration::from_secs(8),ws.send(Message::Text(text.into()))).await,Ok(Ok(()))){break},
                    None=>{let _=timeout(Duration::from_secs(1),ws.close(None)).await;break},
                },
                frame=ws.next()=>match frame {
                    Some(Ok(Message::Text(t)))=>if events.send(json!({"data":t.as_str()})).is_err(){break},
                    Some(Ok(Message::Close(Some(c))))=>{let _=events.send(json!({"code":u16::from(c.code),"reason":c.reason.as_str()}));break},
                    Some(Ok(Message::Close(None)))|None|Some(Err(_))=>break,
                    _=>{}
                }
            }
        }
    }
    disconnect(net, id);
    Ok(())
}
// Keep the session in HttpOnly cookies and the Windows vault. Never return it to JS.
#[tauri::command]
pub async fn session_web(
    window: tauri::WebviewWindow,
    net: State<'_, Arc<Network>>,
    route: usize,
    action: String,
) -> Result<bool, String> {
    use tauri::webview::cookie::{Cookie, SameSite};
    let domain = *HOSTS.get(route).ok_or(OFFLINE)?;
    if window.label() != "main" {
        return Err(OFFLINE.into());
    }
    let current = net.token.lock().unwrap().clone();
    match action.as_str() {
        "write" => {
            if !current.is_empty() {
                let cookie = Cookie::build(("yj", current.clone()))
                    .domain(domain)
                    .path("/")
                    .http_only(true)
                    .secure(true)
                    .same_site(SameSite::None)
                    .build();
                window.set_cookie(cookie).map_err(|_| OFFLINE)?;
            }
        }
        "read" => {
            let url = format!("https://{domain}/api/me")
                .parse()
                .map_err(|_| OFFLINE)?;
            let token = window
                .cookies_for_url(url)
                .map_err(|_| OFFLINE)?
                .into_iter()
                .find(|c| {
                    c.name() == "yj" && c.http_only() == Some(true) && c.secure() == Some(true)
                })
                .map(|c| c.value().to_string())
                .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))
                .ok_or("WebView2 не сохранил сеанс")?;
            vault()
                .and_then(|v| v.set_password(&token))
                .map_err(|_| OFFLINE)?;
            *net.token.lock().unwrap() = token;
        }
        "clear" => {
            net.token.lock().unwrap().clear();
            let _ = vault().and_then(|v| v.delete_credential());
            for host in HOSTS {
                let url = format!("https://{host}/api/me")
                    .parse()
                    .map_err(|_| OFFLINE)?;
                for cookie in window.cookies_for_url(url).unwrap_or_default() {
                    if cookie.name() == "yj" {
                        let _ = window.delete_cookie(cookie);
                    }
                }
            }
        }
        _ => return Err(OFFLINE.into()),
    }
    Ok(!current.is_empty())
}
// The fallback is a remote web client. Do not copy the native keyring cookie to it.
#[tauri::command]
pub async fn browser_fallback(app: tauri::AppHandle, route: usize) -> Result<(), String> {
    use tauri::Manager;
    let host = *HOSTS.get(route).ok_or("Неизвестный адрес")?;
    let label = format!("browser-{route}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.show();
        let _ = w.unminimize();
        return w.set_focus().map_err(|e| e.to_string());
    }
    let url = format!("https://{host}/").parse().map_err(|_| OFFLINE)?;
    tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::External(url))
        .on_navigation(move |url| {
            url.scheme() == "https"
                && url.host_str() == Some(host)
                && url.port_or_known_default() == Some(443)
        })
        .title(format!("YTJ · WebView2 · {host}"))
        .inner_size(1150., 760.)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}
#[cfg(test)]
mod dns_tests {
    use super::*;
    #[test]
    fn accepts_global_ipv6() {
        let d = json!({"Status":0,"Answer":[{"type":28,"data":"::1"},{"type":28,"data":"fd00::1"},{"type":28,"data":"2606:4700::1"}]});
        assert_eq!(
            public_answers(&d),
            vec!["[2606:4700::1]:443"
                .parse::<std::net::SocketAddr>()
                .unwrap()]
        );
    }
    #[test]
    fn only_public_a_records() {
        let mut d = json!({"Status":0,"Answer":[{"type":1,"data":"127.0.0.1"},{"type":1,"data":"192.168.1.1"},{"type":5,"data":"1.1.1.1"},{"type":1,"data":"104.16.0.1"}]});
        assert_eq!(
            public_answers(&d),
            vec!["104.16.0.1:443".parse::<std::net::SocketAddr>().unwrap()]
        );
        d["Status"] = json!(3);
        assert!(public_answers(&d).is_empty());
    }
}
