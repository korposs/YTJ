use std::{env, path::PathBuf, process::Command};
use std::os::windows::process::CommandExt;

#[tauri::command]
pub fn windows_integration(action: String) -> Result<bool, String> {
    let path = env::var_os("YTJ_LAUNCHER").map(PathBuf::from)
        .or_else(||env::current_exe().ok()).ok_or("Не найден EXE")?;
    if !path.is_absolute() || !path.is_file() || path.extension().and_then(|v|v.to_str()).is_none_or(|v|!v.eq_ignore_ascii_case("exe")) {
        return Err("Не найден запускаемый файл".into())
    }
    let folder = match action.as_str() {
        "desktop" => "DesktopDirectory",
        "status" | "enable" | "disable" => "Startup",
        _ => return Err("Неизвестная настройка".into())
    };
    let script = r#"
$ErrorActionPreference='Stop'
$folder=[Environment]::GetFolderPath($env:YTJ_FOLDER)
if(!$folder){exit 2}
$file=Join-Path $folder 'YopsToJmehel.lnk'
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut($file)
$exists=Test-Path -LiteralPath $file
if($env:YTJ_ACTION -eq 'status'){
 if($exists -and $link.TargetPath -eq $env:YTJ_EXE){exit 0}
 exit 3
}
if($exists -and $link.Description -ne 'YopsToJmehel Desktop' -and $link.TargetPath -ne $env:YTJ_EXE){exit 4}
if($env:YTJ_ACTION -eq 'disable'){
 if($exists){Remove-Item -LiteralPath $file}
 exit 3
}
$link.TargetPath=$env:YTJ_EXE
$link.WorkingDirectory=Split-Path -LiteralPath $env:YTJ_EXE
$link.Arguments=''
$link.Description='YopsToJmehel Desktop'
$link.IconLocation=$env:YTJ_EXE+',0'
$link.Save()
if(!(Test-Path -LiteralPath $file)){exit 2}
"#;
    let ps=PathBuf::from(env::var_os("SystemRoot").ok_or("Windows не найдена")?)
        .join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    let status=Command::new(ps).creation_flags(0x08000000)
        .args(["-NoProfile","-NonInteractive","-Command",script])
        .env("YTJ_EXE",path).env("YTJ_ACTION",action).env("YTJ_FOLDER",folder)
        .status().map_err(|_|"Не удалось открыть настройки Windows")?;
    match status.code(){
        Some(0)=>Ok(true),Some(3)=>Ok(false),
        Some(4)=>Err("В этой папке уже есть другой ярлык YopsToJmehel".into()),
        _=>Err("Windows не удалось сохранить ярлык".into())
    }
}
