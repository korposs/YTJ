#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod network;
mod integration;
mod updates;
use network::Network;
use std::sync::Arc;
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
use windows_core::Interface;

#[tauri::command]
async fn save_photo(window:tauri::WebviewWindow, request:tauri::ipc::Request<'_>)->Result<String,String>{
    use std::io::Write;
    if window.label()!="main"{return Err("Нет доступа".into())}
    let tauri::ipc::InvokeBody::Raw(data)=request.body() else{return Err("Нет изображения".into())};
    if data.len()>12*1024*1024{return Err("Слишком большой файл".into())}
    let ext=if data.starts_with(b"\x89PNG\r\n\x1a\n"){"png"}
      else if data.starts_with(&[255,216,255]){"jpg"}
      else if data.starts_with(b"GIF89a")||data.starts_with(b"GIF87a"){"gif"}
      else if data.starts_with(b"RIFF")&&data.get(8..12)==Some(b"WEBP"){"webp"}
      else{return Err("Неизвестный формат".into())};
    let now=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis();
    let name=format!("YTJ-{now}.{ext}");
    let path=window.path().download_dir().map_err(|e|e.to_string())?.join(&name);
    let mut file=std::fs::OpenOptions::new().write(true).create_new(true).open(path).map_err(|e|e.to_string())?;
    file.write_all(data).map_err(|e|e.to_string())?;
    Ok(name)
}
fn show(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn to_tray(window: tauri::WebviewWindow) {
    let _ = window.hide();
}

#[tauri::command]
fn notify(
    app: tauri::AppHandle,
    title: String,
    body: String,
    channel: String,
) -> Result<(), String> {
    let id = app.config().identifier.clone();
    let key = windows_registry::CURRENT_USER
        .create(format!(r"Software\Classes\AppUserModelId\{id}"))
        .map_err(|e| e.to_string())?;
    key.set_string("DisplayName", "YopsToJmehel")
        .map_err(|e| e.to_string())?;
    tauri_winrt_notification::Toast::new(&id)
        .sound(None)
        .title(&title.chars().take(100).collect::<String>())
        .text1(&body.chars().take(180).collect::<String>())
        .on_activated(move |_| {
            show(&app);
            let _ = app.emit("notification-open", &channel);
            Ok(())
        })
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn idle_seconds()->Result<u32,String>{
    #[repr(C)]struct LastInput {size:u32,tick:u32}
    #[link(name="user32")]extern "system"{fn GetLastInputInfo(info:*mut LastInput)->i32;}
    #[link(name="kernel32")]extern "system"{fn GetTickCount()->u32;}
    let mut input=LastInput{size:std::mem::size_of::<LastInput>() as u32,tick:0};
    unsafe{if GetLastInputInfo(&mut input)==0{return Err("Нет данных активности".into())}
    Ok(GetTickCount().wrapping_sub(input.tick)/1000)}
}
#[tauri::command]
fn external_link(url:String)->Result<(),String>{
    let target=tauri::Url::parse(&url).map_err(|_|"Неверная ссылка")?;
    if !matches!(target.scheme(),"http"|"https")||target.host_str().is_none()||!target.username().is_empty()||target.password().is_some(){return Err("Недопустимый адрес".into())}
    std::process::Command::new("explorer.exe").arg(target.as_str()).spawn().map_err(|_|"Ошибка открытия ссылки")?;
    Ok(())
}
fn bind_keys(app:&tauri::AppHandle,micro:&str,head:&str)->Result<(),String>{
    for (key,name) in [(micro,"mute-toggle"),(head,"headset-toggle")]{
        app.global_shortcut().on_shortcut(key,move |app,_,event|{
            if event.state()==ShortcutState::Pressed{let _=app.emit(name,());}
        }).map_err(|_|format!("Не удалось назначить {key}. Выбери другое сочетание."))?;
    }
    Ok(())
}
struct Hotkeys(std::sync::Mutex<(String,String)>);
#[tauri::command]
async fn update_keys(app:tauri::AppHandle,micro:String,head:String,keys:tauri::State<'_, Hotkeys>)->Result<(),String>{
    let mut old=keys.0.try_lock().map_err(|_|"Настройка клавиш занята".to_string())?;
    if micro==head||[&micro,&head].iter().any(|k|k.len()>36||(!k.contains("Ctrl+")&&!k.contains("Alt+"))){
        return Err("Нужны два разных сочетания с Ctrl или Alt".into())
    }
    let _=app.global_shortcut().unregister_all();
    if let Err(e)=bind_keys(&app,&micro,&head){
        let _=app.global_shortcut().unregister_all();
        let _=bind_keys(&app,&old.0,&old.1);return Err(e)
    }
    *old=(micro,head);Ok(())
}
fn main() {
    if updates::follow_update(){return}
    let net = Arc::new(Network::new());
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new().build(),
        )
        .manage(Hotkeys(std::sync::Mutex::new(("Ctrl+Shift+M".to_string(),"Ctrl+Shift+D".to_string()))))
        .manage(net.clone())
        .on_window_event(|window, event| {
            if window.label()!="main"{return}
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.hide().is_ok() {
                    api.prevent_close();
                    let _ = window.emit("hidden-to-tray", ());
                }
            }
        })
        .register_asynchronous_uri_scheme_protocol("media", move |_, req, responder| {
            let net = net.clone();
            tauri::async_runtime::spawn(async move {
                let response = tauri::http::Response::builder()
                    .header("X-Content-Type-Options", "nosniff")
                    .header("Access-Control-Allow-Origin","https://tauri.localhost")
                    .header("Cache-Control", "no-store");
                let image = net.image(req.uri().path()).await;
                responder.respond(match image {
                    Some((mime, bytes)) => {
                        response.header("Content-Type", mime).body(bytes).unwrap()
                    }
                    None => response.status(404).body(Vec::new()).unwrap(),
                });
            });
        })
        .setup(|app| {
            let window = app.get_webview_window("main").expect("main window");
            window.with_webview(|view| {
                // Access the COM controller only on its owning WebView thread.
                let result = unsafe {
                    view.controller()
                        .CoreWebView2()
                        .and_then(|core| core.Settings())
                        .and_then(|settings| {
                            settings.SetAreDefaultContextMenusEnabled(false)?;
                            settings
                                .cast::<ICoreWebView2Settings3>()?
                                .SetAreBrowserAcceleratorKeysEnabled(false)
                        })
                };
                if let Err(error) = result {
                    eprintln!("WebView2 settings: {error}");
                }
            })?;
            let menu = MenuBuilder::new(app)
                .text("open", "Открыть YopsToJmehel")
                .text("mic", "Включить / выключить микрофон")
                .separator()
                .text("recover", "Перезапустить интерфейс и выйти из звонка")
                .text("quit", "Выйти")
                .build()?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("YopsToJmehel")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "open" => show(app),
                    "mic" => {
                        let _ = app.emit("mute-toggle", ());
                    }
                    "recover" => {
                        if let Some(window)=app.get_webview_window("main"){
                            let _=window.reload();
                            show(app);
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show(tray.app_handle());
                    }
                })
                .build(app)?;
            let _=bind_keys(app.handle(),"Ctrl+Shift+M","Ctrl+Shift+D");
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_photo,idle_seconds,update_keys,external_link,updates::stage_update,network::session_web,
            network::browser_fallback,
            integration::windows_integration,
            network::api,
            network::socket,
            network::send_frame,
            network::disconnect,
            to_tray,
            notify,
            updates::check_update,
            updates::download_page,
            updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("Не удалось запустить YopsToJmehel");
}
