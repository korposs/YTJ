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
            host: AtomicUsize::new(0),
            token: Mutex::new(token),
            socket: Mutex::new(None),
        }
    }
    fn cookie(&self) -> String {
        format!("yj={}", self.token.lock().unwrap())
    }
    async fn probe(&self, idx: usize) -> Result<Value, String> {
        let origin = format!("https://{}", HOSTS[idx]);
        let res = self
            .client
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
        let url = format!(
            "https://{}{}",
            HOSTS[self.host.load(Ordering::Relaxed)],
            path
        );
        let res = self
            .client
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
            "image/png" | "image/jpeg" | "image/gif" | "image/webp"
            | "audio/mpeg" | "audio/wav" | "audio/ogg" | "audio/webm" | "audio/mp4"
            | "video/mp4" | "video/webm"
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
        "me" | "auth" | "profile" | "recovery" | "upload" | "logout"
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
        net.client
            .post(url)
            .timeout(Duration::from_secs(90))
            .header(header::CONTENT_TYPE, data["mime"].as_str().unwrap_or(""))
            .body(bytes)
    } else {
        net.client.post(url).json(&data)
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
    let host = HOSTS[net.host.load(Ordering::Relaxed)];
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
    let connection = timeout(Duration::from_secs(11), connect_async(request)).await;
    if let Ok(Ok((mut ws, _))) = connection {
        loop {
            tokio::select! {
                packet=rx.recv()=>match packet {
                    Some(text)=>if ws.send(Message::Text(text.into())).await.is_err(){break},
                    None=>{let _=ws.close(None).await;break},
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
