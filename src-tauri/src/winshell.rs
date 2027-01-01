//! Windows shell integration: verbs, terminal, wallpaper, shortcuts, the system clipboard.
#![allow(unused_imports)]
use crate::ops::unique_target;
use crate::to_string;
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
mod imp {
    use super::*;
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;

    pub fn wide(s: &str) -> Vec<u16> {
        std::ffi::OsStr::new(s).encode_wide().chain(Some(0)).collect()
    }

    pub fn volume_info(root: &str) -> (String, String) {
        use windows_sys::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeInformationW};
        let w = wide(root);
        let mut name = [0u16; 261];
        let ok = unsafe {
            GetVolumeInformationW(w.as_ptr(), name.as_mut_ptr(), name.len() as u32, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), 0)
        };
        let label = if ok != 0 {
            let len = name.iter().position(|&c| c == 0).unwrap_or(0);
            String::from_utf16_lossy(&name[..len])
        } else {
            String::new()
        };
        let kind = match unsafe { GetDriveTypeW(w.as_ptr()) } {
            2 => "removable",
            3 => "fixed",
            4 => "network",
            5 => "cdrom",
            _ => "other",
        };
        (label, kind.to_string())
    }

    /// ShellExecuteEx on its own COM thread. "properties" shows Windows' own Properties dialog.
    pub fn verb(path: String, verb: &'static str) -> Result<(), String> {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            use windows_sys::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
            use windows_sys::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_INVOKEIDLIST, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
            unsafe { CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as u32) };
            let (wv, wf) = (wide(verb), wide(&path));
            let mut info: SHELLEXECUTEINFOW = unsafe { std::mem::zeroed() };
            info.cbSize = std::mem::size_of::<SHELLEXECUTEINFOW>() as u32;
            info.fMask = SEE_MASK_INVOKEIDLIST | SEE_MASK_NOCLOSEPROCESS;
            info.lpVerb = wv.as_ptr();
            info.lpFile = wf.as_ptr();
            info.nShow = 1; // SW_SHOWNORMAL
            let ok = unsafe { ShellExecuteExW(&mut info) } != 0;
            let _ = tx.send(ok);
            if verb == "properties" {
                // the dialog lives on this thread's COM apartment; keep it around while it's open
                std::thread::sleep(std::time::Duration::from_secs(1800));
            }
        });
        match rx.recv_timeout(std::time::Duration::from_secs(20)) {
            Ok(true) => Ok(()),
            Ok(false) => Err("Windows couldn't do that for this item".into()),
            Err(_) => Ok(()),
        }
    }

    fn powershell(script: &str) -> Result<String, String> {
        let out = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| e.to_string())?;
        if out.status.success() {
            Ok(String::from_utf8_lossy(&out.stdout).into_owned())
        } else {
            Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
        }
    }

    fn ps_quote(s: &str) -> String {
        format!("'{}'", s.replace('\'', "''"))
    }

    pub fn open_with(path: String) -> Result<(), String> {
        Command::new("rundll32.exe").arg("shell32.dll,OpenAs_RunDLL").arg(path).spawn().map(|_| ()).map_err(|e| e.to_string())
    }

    pub fn terminal(dir: String) -> Result<(), String> {
        if Command::new("wt.exe").args(["-d", &dir]).spawn().is_ok() {
            return Ok(());
        }
        Command::new("powershell.exe").arg("-NoExit").current_dir(&dir).creation_flags(CREATE_NEW_CONSOLE).spawn().map(|_| ()).map_err(|e| e.to_string())
    }

    pub fn reveal(path: String) -> Result<(), String> {
        Command::new("explorer.exe").raw_arg(format!("/select,\"{path}\"")).spawn().map(|_| ()).map_err(|e| e.to_string())
    }

    pub fn wallpaper(path: String) -> Result<(), String> {
        use windows_sys::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SPI_SETDESKWALLPAPER};
        let mut w = wide(&path);
        let ok = unsafe { SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, w.as_mut_ptr().cast(), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE) };
        if ok != 0 { Ok(()) } else { Err("Windows didn't accept that image as a wallpaper".into()) }
    }

    pub fn shortcut(path: String) -> Result<String, String> {
        let p = Path::new(&path);
        let dir = p.parent().ok_or("Can't make a shortcut here")?;
        let stem = p.file_name().unwrap_or_default().to_string_lossy();
        let lnk = unique_target(dir, std::ffi::OsStr::new(&format!("{stem} - Shortcut.lnk")));
        let lnk = to_string(&lnk);
        powershell(&format!(
            "$s=(New-Object -ComObject WScript.Shell).CreateShortcut({}); $s.TargetPath={}; $s.WorkingDirectory={}; $s.Save()",
            ps_quote(&lnk),
            ps_quote(&path),
            ps_quote(&to_string(dir))
        ))?;
        Ok(lnk)
    }

    pub fn clip_set(paths: Vec<String>) -> Result<(), String> {
        let list = paths.iter().map(|p| ps_quote(p)).collect::<Vec<_>>().join(",");
        powershell(&format!("Set-Clipboard -LiteralPath {list}")).map(|_| ())
    }

    pub fn clip_get() -> Result<Vec<String>, String> {
        let out = powershell("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }")?;
        Ok(out.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect())
    }
}

#[cfg(windows)]
pub use imp::volume_info;

fn not_here<T>() -> Result<T, String> {
    Err("Only available on Windows".into())
}

#[tauri::command]
pub async fn shell_verb(path: String, verb: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        let v: &'static str = match verb.as_str() {
            "runas" => "runas",
            "properties" => "properties",
            "print" => "print",
            "edit" => "edit",
            _ => return Err("Unknown action".into()),
        };
        return tauri::async_runtime::spawn_blocking(move || imp::verb(path, v)).await.map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = (path, verb);
        not_here()
    }
}

#[tauri::command]
pub fn open_with(path: String) -> Result<(), String> {
    #[cfg(windows)]
    return imp::open_with(path);
    #[cfg(not(windows))]
    {
        let _ = path;
        not_here()
    }
}

#[tauri::command]
pub fn open_terminal(dir: String) -> Result<(), String> {
    #[cfg(windows)]
    return imp::terminal(dir);
    #[cfg(not(windows))]
    {
        Command::new("x-terminal-emulator").current_dir(dir).spawn().map(|_| ()).map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    #[cfg(windows)]
    return imp::reveal(path);
    #[cfg(not(windows))]
    {
        let _ = path;
        not_here()
    }
}

#[tauri::command]
pub fn set_wallpaper(path: String) -> Result<(), String> {
    #[cfg(windows)]
    return imp::wallpaper(path);
    #[cfg(not(windows))]
    {
        let _ = path;
        not_here()
    }
}

#[tauri::command]
pub async fn create_shortcut(path: String) -> Result<String, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || imp::shortcut(path)).await.map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = path;
        not_here()
    }
}

/// Puts files on the Windows clipboard so Paste works in the real Explorer too
#[tauri::command]
pub async fn sys_clip_set(paths: Vec<String>) -> Result<(), String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(move || imp::clip_set(paths)).await.map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    {
        let _ = paths;
        Ok(())
    }
}

/// Files copied in another app (e.g. Windows Explorer)
#[tauri::command]
pub async fn sys_clip_get() -> Result<Vec<String>, String> {
    #[cfg(windows)]
    return tauri::async_runtime::spawn_blocking(imp::clip_get).await.map_err(|e| e.to_string())?;
    #[cfg(not(windows))]
    Ok(Vec::new())
}
