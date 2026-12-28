use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use ed25519_dalek::{Signature, VerifyingKey};
use reqwest::Client;
use semver::Version;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{fs, io::Write, path::PathBuf, process::Command, time::Duration};

const RELEASE: &str = "https://github.com/korposs/YTJ/releases/download";
const LATEST: &str = "https://api.github.com/repos/korposs/YTJ/releases/latest";
const INVALID: &str = "Подпись или содержимое обновления не прошли проверку.";
const NETWORK: &str = "Не удалось получить обновление с GitHub. Повтори позже.";
const SAVE: &str = "Не удалось заменить EXE. Проверь доступ к папке и свободное место.";
const LAUNCHER: &str = "Запусти переносимый EXE из Releases для обновления.";
type Result<T> = std::result::Result<T, &'static str>;

async fn download(url: &str, limit: usize) -> Result<Vec<u8>> {
    let mut res = Client::builder()
        .user_agent("YopsToJmehel-Desktop")
        .https_only(true)
        .timeout(Duration::from_secs(if limit > 1000000 { 180 } else { 18 }))
        .build()
        .map_err(|_| NETWORK)?
        .get(url)
        .send()
        .await
        .map_err(|_| NETWORK)?
        .error_for_status()
        .map_err(|_| NETWORK)?;
    let mut data = Vec::new();
    while let Some(chunk) = res.chunk().await.map_err(|_| NETWORK)? {
        if data.len() + chunk.len() > limit {
            return Err(INVALID);
        }
        data.extend_from_slice(&chunk);
    }
    Ok(data)
}

fn verify(raw: &[u8], version: &Version, key: &str) -> Result<Value> {
    let doc: Value = serde_json::from_slice(raw).map_err(|_| INVALID)?;
    let bytes = STANDARD
        .decode(doc["payload"].as_str().ok_or(INVALID)?)
        .map_err(|_| INVALID)?;
    let sig = STANDARD
        .decode(doc["signature"].as_str().ok_or(INVALID)?)
        .map_err(|_| INVALID)?;
    let public: [u8; 32] = URL_SAFE_NO_PAD
        .decode(key.trim())
        .map_err(|_| INVALID)?
        .try_into()
        .map_err(|_| INVALID)?;
    VerifyingKey::from_bytes(&public)
        .map_err(|_| INVALID)?
        .verify_strict(&bytes, &Signature::from_slice(&sig).map_err(|_| INVALID)?)
        .map_err(|_| INVALID)?;
    let info: Value = serde_json::from_slice(&bytes).map_err(|_| INVALID)?;
    if info["version"] != version.to_string() || info["target"] != "YTJ-windows-x64" {
        return Err(INVALID);
    }
    Ok(info)
}

async fn latest() -> Result<Option<(Value, Vec<u8>)>> {
    let json: Value =
        serde_json::from_slice(&download(LATEST, 512000).await?).map_err(|_| NETWORK)?;
    let tag = json["tag_name"]
        .as_str()
        .and_then(|s| s.strip_prefix('v'))
        .ok_or(INVALID)?;
    let version = Version::parse(tag).map_err(|_| INVALID)?;
    if version <= Version::parse(env!("CARGO_PKG_VERSION")).unwrap() {
        return Ok(None);
    }
    let raw = download(&format!("{RELEASE}/v{version}/ytj-win64.json"), 32000).await?;
    Ok(Some((
        verify(&raw, &version, include_str!("../update.pub"))?,
        raw,
    )))
}

#[tauri::command]
pub async fn check_update() -> Result<Value> {
    Ok(json!({"current":env!("CARGO_PKG_VERSION"),"available":latest().await?.map(|v|v.0)}))
}

fn launcher_dir() -> Result<PathBuf> {
    Ok(PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or(SAVE)?)
        .join("YopsToJmehel")
        .join("Launcher"))
}
fn atomic_write(target: &std::path::Path, bytes: &[u8]) -> Result<()> {
    let temp = target.with_extension(format!("{}.partial", std::process::id()));
    let mut f = fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp)
        .map_err(|_| SAVE)?;
    let saved = f.write_all(bytes).and_then(|_| f.sync_all());
    drop(f);
    if saved.is_err() || fs::rename(&temp, target).is_err() {
        let _ = fs::remove_file(temp);
        return Err(SAVE);
    }
    Ok(())
}
fn newer_launcher(raw: &[u8], key: &str) -> Option<PathBuf> {
    let doc: Value = serde_json::from_slice(raw).ok()?;
    let version = Version::parse(doc["version"].as_str()?).ok()?;
    if version <= Version::parse(env!("CARGO_PKG_VERSION")).ok()? {
        return None;
    }
    let info = verify(&serde_json::to_vec(&doc["signed"]).ok()?, &version, key).ok()?;
    let path = PathBuf::from(doc["path"].as_str()?);
    if !path.is_absolute()
        || path.to_string_lossy().starts_with(r"\\")
        || !path.extension()?.to_str()?.eq_ignore_ascii_case("exe")
    {
        return None;
    }
    if fs::metadata(&path).ok()?.len() > 96 * 1024 * 1024 {
        return None;
    }
    let hash = format!("{:x}", Sha256::digest(fs::read(&path).ok()?));
    info["sha256"]
        .as_str()?
        .eq_ignore_ascii_case(&hash)
        .then_some(path)
}
pub fn follow_update() -> bool {
    let Some(dir) = launcher_dir().ok() else {
        return false;
    };
    let file = dir.join("latest.json");
    if !fs::metadata(&file).is_ok_and(|m| m.len() < 64000) {
        return false;
    }
    let Ok(data) = fs::read(file) else {
        return false;
    };
    let Some(path) = newer_launcher(&data, include_str!("../update.pub")) else {
        return false;
    };
    Command::new(path)
        .env_remove("YTJ_WAIT_PID")
        .spawn()
        .is_ok()
}
fn install(target: PathBuf, bytes: &[u8], expected: &str) -> Result<PathBuf> {
    if !expected.eq_ignore_ascii_case(&format!("{:x}", Sha256::digest(bytes))) {
        return Err(INVALID);
    }
    if target
        .extension()
        .is_none_or(|s| !s.eq_ignore_ascii_case("exe"))
    {
        return Err(LAUNCHER);
    }
    let original = fs::read(&target).map_err(|_| LAUNCHER)?;
    let hash = std::env::var("YTJ_LAUNCHER_HASH").map_err(|_| LAUNCHER)?;
    if format!("{:X}", Sha256::digest(&original)) != hash {
        return Err(LAUNCHER);
    }
    atomic_write(&target, bytes)?;
    Ok(target)
}

#[tauri::command]
pub async fn stage_update(version: String) -> Result<()> {
    let (info, raw) = latest().await?.ok_or(INVALID)?;
    if info["version"] != version {
        return Err(INVALID);
    }
    let dir = launcher_dir()?;
    fs::create_dir_all(&dir).map_err(|_| SAVE)?;
    let target = dir.join(format!("YopsToJmehel-{version}.exe"));
    let expected = info["sha256"].as_str().ok_or(INVALID)?;
    if !fs::metadata(&target).is_ok_and(|m| m.len() <= 96 * 1024 * 1024)
        || !fs::read(&target)
            .is_ok_and(|b| format!("{:x}", Sha256::digest(&b)).eq_ignore_ascii_case(expected))
    {
        let bytes = download(
            &format!("{RELEASE}/v{version}/YopsToJmehel-x64.exe"),
            96 * 1024 * 1024,
        )
        .await?;
        if !expected.eq_ignore_ascii_case(&format!("{:x}", Sha256::digest(&bytes))) {
            return Err(INVALID);
        }
        atomic_write(&target, &bytes)?;
    }
    let signed: Value = serde_json::from_slice(&raw).map_err(|_| INVALID)?;
    let doc = json!({"version":version,"signed":signed,"path":target});
    atomic_write(&dir.join("latest.json"), doc.to_string().as_bytes())
}
#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, version: String) -> Result<()> {
    let path = std::env::var_os("YTJ_LAUNCHER");
    let (info, raw) = latest().await?.ok_or("Версия уже актуальна")?;
    if info["version"] != version {
        return Err("Появилась другая версия. Проверь обновления ещё раз.");
    }
    let bytes = download(
        &format!("{RELEASE}/v{version}/YopsToJmehel-x64.exe"),
        96 * 1024 * 1024,
    )
    .await?;
    let expected = info["sha256"].as_str().ok_or(INVALID)?;
    let result = match path {
        Some(p) => install(p.into(), &bytes, expected),
        None => Err(LAUNCHER),
    };
    let target = match result {
        Err(LAUNCHER) | Err(SAVE) => {
            if !expected.eq_ignore_ascii_case(&format!("{:x}", Sha256::digest(&bytes))) {
                return Err(INVALID);
            }
            let folder = launcher_dir()?;
            fs::create_dir_all(&folder).map_err(|_| SAVE)?;
            let target = folder.join("YopsToJmehel-x64.exe");
            atomic_write(&target, &bytes)?;
            target
        }
        result => result?,
    };
    if let Ok(dir) = launcher_dir() {
        if fs::create_dir_all(&dir).is_ok() {
            let signed: Value = serde_json::from_slice(&raw).map_err(|_| INVALID)?;
            let doc = json!({"version":version,"signed":signed,"path":target});
            let _ = atomic_write(&dir.join("latest.json"), doc.to_string().as_bytes());
        }
    }
    Command::new(target)
        .env("YTJ_WAIT_PID", std::process::id().to_string())
        .spawn()
        .map_err(|_| "Файл обновлён. Закрой приложение через трей и запусти EXE снова.")?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn download_page() -> Result<()> {
    Command::new("explorer.exe")
        .arg("https://github.com/korposs/YTJ/releases/latest/download/YopsToJmehel-x64.exe")
        .spawn()
        .map_err(|_| NETWORK)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
    #[test]
    fn redirect_checks_signature_version_and_file() {
        let sk = SigningKey::from_bytes(&[9; 32]);
        let key = URL_SAFE_NO_PAD.encode(sk.verifying_key().as_bytes());
        let target = std::env::temp_dir().join(format!("ytj-{}-redirect.exe", std::process::id()));
        let bytes = b"test only";
        atomic_write(&target, bytes).unwrap();
        let data=json!({"target":"YTJ-windows-x64","version":"9.0.0","sha256":format!("{:x}",Sha256::digest(bytes))}).to_string();
        let signed = json!({"payload":STANDARD.encode(data.as_bytes()),"signature":STANDARD.encode(sk.sign(data.as_bytes()).to_bytes())});
        let mut doc = json!({"version":"9.0.0","path":target,"signed":signed});
        assert_eq!(
            newer_launcher(doc.to_string().as_bytes(), &key),
            Some(target.clone())
        );
        doc["version"] = json!("9.0.1");
        assert!(newer_launcher(doc.to_string().as_bytes(), &key).is_none());
        doc["version"] = json!("9.0.0");
        atomic_write(&target, b"changed").unwrap();
        assert!(newer_launcher(doc.to_string().as_bytes(), &key).is_none());
        fs::remove_file(target).unwrap();
    }
    #[test]
    fn only_accept_correctly_signed_target_version() {
        let sk = SigningKey::from_bytes(&[1; 32]);
        let key = URL_SAFE_NO_PAD.encode(sk.verifying_key().as_bytes());
        let payload = br#"{"target":"YTJ-windows-x64","version":"0.5.1"}"#;
        let mut doc = json!({"payload":STANDARD.encode(payload),"signature":STANDARD.encode(sk.sign(payload).to_bytes())});
        let v = Version::parse("0.5.1").unwrap();
        assert!(verify(doc.to_string().as_bytes(), &v, &key).is_ok());
        assert!(verify(
            doc.to_string().as_bytes(),
            &Version::parse("0.5.2").unwrap(),
            &key
        )
        .is_err());
        doc["payload"] = json!(STANDARD.encode(b"changed"));
        assert!(verify(doc.to_string().as_bytes(), &v, &key).is_err());
        assert_eq!(
            install("example.exe".into(), b"changed", "incorrect"),
            Err(INVALID)
        );
    }
}
