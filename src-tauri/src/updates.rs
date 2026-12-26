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

async fn latest() -> Result<Option<Value>> {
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
    Ok(Some(verify(&raw, &version, include_str!("../update.pub"))?))
}

#[tauri::command]
pub async fn check_update() -> Result<Value> {
    Ok(json!({"current":env!("CARGO_PKG_VERSION"),"available":latest().await?}))
}

fn install(target: PathBuf, bytes: &[u8], expected: &str) -> Result<()> {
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
    let temp = target.with_extension(format!("{}.partial", std::process::id()));
    let mut file = fs::File::create_new(&temp).map_err(|_| SAVE)?;
    let written = file.write_all(bytes).and_then(|_| file.sync_all());
    drop(file);
    if written.and_then(|_| fs::rename(&temp, &target)).is_err() {
        let _ = fs::remove_file(temp);
        return Err(SAVE);
    }
    Command::new(target)
        .env("YTJ_WAIT_PID", std::process::id().to_string())
        .spawn()
        .map_err(|_| "Файл обновлён. Закрой приложение через трей и запусти EXE снова.")?;
    Ok(())
}

#[tauri::command]
pub async fn install_update(app: tauri::AppHandle, version: String) -> Result<()> {
    let path = std::env::var_os("YTJ_LAUNCHER").ok_or(LAUNCHER)?;
    let info = latest().await?.ok_or("Версия уже актуальна")?;
    if info["version"] != version {
        return Err("Появилась другая версия. Проверь обновления ещё раз.");
    }
    let bytes = download(
        &format!("{RELEASE}/v{version}/YopsToJmehel-x64.exe"),
        96 * 1024 * 1024,
    )
    .await?;
    install(path.into(), &bytes, info["sha256"].as_str().ok_or(INVALID)?)?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};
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
