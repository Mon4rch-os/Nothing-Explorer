//! Themes shared with DotBar: read DotBar's live theme, and pick colours from the wallpaper
//! with the same algorithm DotBar uses ("From my wallpaper").

use serde::Serialize;
use std::fs;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};

#[derive(Serialize, Default, Debug, PartialEq)]
pub struct ThemeColors {
    pub id: String,
    pub theme: String,       // "Light" | "Dark" | "System" | "Schedule"
    pub accent: String,      // #RRGGBB
    pub panel: String,       // window background ("" = default)
    pub pill: String,
    pub card: String,
    pub flyout: String,
    pub text: String,
    pub tint: f64,
    pub light_at: String,
    pub dark_at: String,
    pub modified: u64,       // settings file mtime, so the UI can skip unchanged polls
}

fn dotbar_settings_path() -> Option<PathBuf> {
    dirs::config_dir().map(|d| d.join("DotBar").join("settings.json"))
}

fn s(v: &serde_json::Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").trim().to_string()
}

#[cfg(windows)]
fn windows_accent() -> Option<String> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let k = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Microsoft\Windows\DWM").ok()?;
    let abgr: u32 = k.get_value("AccentColor").ok()?;
    Some(format!("#{:02X}{:02X}{:02X}", abgr & 0xFF, (abgr >> 8) & 0xFF, (abgr >> 16) & 0xFF))
}
#[cfg(not(windows))]
fn windows_accent() -> Option<String> {
    None
}

pub fn parse_dotbar(json: &str, modified: u64) -> Option<ThemeColors> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let use_win = v.get("UseWindowsAccent").and_then(|x| x.as_bool()).unwrap_or(false);
    let mut accent = s(&v, "AccentColor");
    if use_win {
        if let Some(a) = windows_accent() {
            accent = a;
        }
    }
    if accent.is_empty() {
        accent = "#D71921".into();
    }
    let theme = match s(&v, "Theme").as_str() {
        "" => "Light".to_string(),
        t => t.to_string(),
    };
    Some(ThemeColors {
        id: s(&v, "ThemePreset"),
        theme,
        accent,
        panel: s(&v, "ColorPanel"),
        pill: s(&v, "ColorPill"),
        card: s(&v, "ColorCard"),
        flyout: s(&v, "ColorFlyout"),
        text: s(&v, "ColorText"),
        tint: v.get("AccentTint").and_then(|x| x.as_f64()).unwrap_or(0.0),
        light_at: s(&v, "ThemeLightAt"),
        dark_at: s(&v, "ThemeDarkAt"),
        modified,
    })
}

/// DotBar's current theme, or None if DotBar isn't installed / hasn't saved settings yet
#[tauri::command]
pub fn dotbar_theme() -> Option<ThemeColors> {
    let p = dotbar_settings_path()?;
    let modified = fs::metadata(&p).ok()?.modified().ok()?
        .duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
    parse_dotbar(&fs::read_to_string(&p).ok()?, modified)
}

fn wallpaper_path() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Control Panel\Desktop") {
            if let Ok(p) = k.get_value::<String, _>("WallPaper") {
                if !p.is_empty() && Path::new(&p).exists() {
                    return Some(PathBuf::from(p));
                }
            }
        }
    }
    let t = dirs::config_dir()?.join("Microsoft").join("Windows").join("Themes").join("TranscodedWallpaper");
    t.exists().then_some(t)
}

type Rgb = [f64; 3];
fn hex(c: Rgb) -> String {
    format!("#{:02X}{:02X}{:02X}", c[0] as u8, c[1] as u8, c[2] as u8)
}
fn mix(a: Rgb, b: Rgb, t: f64) -> Rgb {
    // DotBar truncates (byte cast), so this does too
    [(a[0] + (b[0] - a[0]) * t).floor(), (a[1] + (b[1] - a[1]) * t).floor(), (a[2] + (b[2] - a[2]) * t).floor()]
}

/// Port of DotBar's Presets.FromWallpaper: a 24-bucket hue histogram weighted by saturation,
/// the strongest bucket becomes the accent, mean brightness picks light or dark.
pub fn theme_from_pixels(rgb: &[[u8; 3]]) -> Option<ThemeColors> {
    if rgb.is_empty() {
        return None;
    }
    let mut lum = 0.0;
    let mut hist = [[0.0f64; 4]; 24];
    for p in rgb {
        let (r, g, b) = (p[0] as f64 / 255.0, p[1] as f64 / 255.0, p[2] as f64 / 255.0);
        lum += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        let mx = r.max(g).max(b);
        let mn = r.min(g).min(b);
        let d = mx - mn;
        let sat = if mx <= 0.0 { 0.0 } else { d / mx };
        if sat < 0.2 || mx < 0.3 || mx > 0.97 {
            continue;
        }
        let h = if d == 0.0 { 0.0 } else if mx == r { ((g - b) / d + 6.0) % 6.0 } else if mx == g { (b - r) / d + 2.0 } else { (r - g) / d + 4.0 };
        let bucket = ((h / 6.0 * 24.0) as usize) % 24;
        hist[bucket][0] += sat;
        hist[bucket][1] += r * sat;
        hist[bucket][2] += g * sat;
        hist[bucket][3] += b * sat;
    }
    lum /= rgb.len() as f64;
    let best = (0..24).max_by(|&a, &b| hist[a][0].partial_cmp(&hist[b][0]).unwrap())?;
    if hist[best][0] <= 0.0 {
        return None;
    }
    let w = hist[best][0];
    let (rr, gg, bb) = (hist[best][1] / w, hist[best][2] / w, hist[best][3] / w);
    let mx = rr.max(gg).max(bb);
    let mn = rr.min(gg).min(bb);
    let sat = (if mx <= 0.0 { 0.0 } else { (mx - mn) / mx }).max(0.58);
    let val = 0.84;
    // Rebuild the colour at a fixed brightness and boosted saturation, keeping its hue.
    // (DotBar uses (mx - c) here, which flips the hue — a pink wallpaper gives a green accent.)
    let f = |c: f64| (255.0 * (val * (1.0 - sat * (1.0 - (c - mn) / (mx - mn).max(1e-6))))).clamp(0.0, 255.0).floor();
    let accent: Rgb = [f(rr), f(gg), f(bb)];
    let dark = lum < 0.42;
    let base: Rgb = if dark { [10.0, 10.0, 10.0] } else { [255.0, 255.0, 255.0] };
    Some(ThemeColors {
        id: "wallpaper".into(),
        theme: if dark { "Dark" } else { "Light" }.into(),
        accent: hex(accent),
        panel: hex(mix(if dark { [18.0; 3] } else { [236.0; 3] }, accent, 0.1)),
        pill: hex(mix(base, accent, 0.05)),
        card: hex(mix(base, accent, 0.05)),
        flyout: hex(mix(base, accent, 0.07)),
        text: hex(mix(if dark { [243.0; 3] } else { [20.0; 3] }, accent, 0.12)),
        tint: 0.08,
        ..Default::default()
    })
}

/// Colours picked from the current desktop wallpaper
#[tauri::command]
pub async fn wallpaper_theme() -> Result<ThemeColors, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let p = wallpaper_path().ok_or("Couldn't find your wallpaper")?;
        let img = image::ImageReader::open(&p).map_err(|e| e.to_string())?
            .with_guessed_format().map_err(|e| e.to_string())?
            .decode().map_err(|_| "Couldn't read your wallpaper image".to_string())?;
        let small = img.thumbnail(96, 96).to_rgb8();
        let px: Vec<[u8; 3]> = small.pixels().map(|p| p.0).collect();
        theme_from_pixels(&px).ok_or_else(|| "Your wallpaper doesn't have a strong colour to use".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_dotbar_settings() {
        let json = r##"{ "Theme": "Dark", "AccentColor": "#F06C9B", "UseWindowsAccent": false,
            "ColorPanel": "#180E13", "ColorPill": "#24151C", "ColorCard": "#24151C", "ColorFlyout": "#1D1117",
            "ColorText": "#F7E4EB", "AccentTint": 0.08, "ThemePreset": "sakuranight", "ThemeLightAt": "07:00", "ThemeDarkAt": "19:00",
            "SomethingElse": [1, 2, 3] }"##;
        let t = parse_dotbar(json, 5).unwrap();
        assert_eq!(t.theme, "Dark");
        assert_eq!(t.accent, "#F06C9B");
        assert_eq!(t.panel, "#180E13");
        assert_eq!(t.id, "sakuranight");
        assert!((t.tint - 0.08).abs() < 1e-9);
        assert!(parse_dotbar("not json", 0).is_none());
        // defaults when DotBar left fields empty
        let d = parse_dotbar("{}", 0).unwrap();
        assert_eq!((d.theme.as_str(), d.accent.as_str(), d.panel.as_str()), ("Light", "#D71921", ""));
    }

    #[test]
    fn wallpaper_picks_the_strong_hue() {
        // mostly pink, bright image -> light theme with a pink accent
        let mut px = vec![[245u8, 170, 200]; 900];
        px.extend(vec![[240u8, 240, 240]; 300]);
        let t = theme_from_pixels(&px).unwrap();
        assert_eq!(t.theme, "Light");
        let a = u32::from_str_radix(&t.accent[1..], 16).unwrap();
        let (r, g, b) = ((a >> 16) & 255, (a >> 8) & 255, a & 255);
        assert!(r > g && r > b && b > g, "pink-ish accent, got {}", t.accent);
        // dark green forest -> dark theme with a green accent
        let px = vec![[30u8, 110, 50]; 1000];
        let t = theme_from_pixels(&px).unwrap();
        assert_eq!(t.theme, "Dark");
        let a = u32::from_str_radix(&t.accent[1..], 16).unwrap();
        assert!(((a >> 8) & 255) > ((a >> 16) & 255));
        // grey image has no colour to use
        assert!(theme_from_pixels(&vec![[128u8, 128, 128]; 100]).is_none());
    }
}

// ------------------------------------------------------------------ Liquid Glass

/// How Wothing OS looks right now, or None when nothing changed since `seen`. `on` is false when it isn't running.
#[derive(Serialize)]
pub struct Wothing { on: bool, glass: bool, dark: bool, accent: String, base: String, card: String, ink: String, tint: f64, shine: f64, bend: f64, picture: String, stamp: u64,
    pic: u64, round: Option<f64>, skin: String, palette: String, font: String, dots: Option<bool>, solid: Option<f64>, version: String }
fn stamp_of(p: &Path) -> u64 { fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as u64).unwrap_or(0) }
#[tauri::command]
pub fn wothing_look(seen: u64) -> Option<Wothing> { look_in(&dirs::config_dir()?.join("Wothing"), seen) }
/// look.json has the colours in use; which theme that is, its lettering and 43PR's transparency are only in Wothing's own settings.
fn look_in(dir: &Path, seen: u64) -> Option<Wothing> {
    let (f, pic, set) = (dir.join("look.json"), dir.join("behind.png"), dir.join("settings.json"));
    let p = stamp_of(&pic); let stamp = stamp_of(&f).max(p).max(stamp_of(&set)); if stamp == 0 || stamp == seen { return None; }
    let read = |f: &Path| fs::read_to_string(f).ok().and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok());
    let v = read(&f)?; let o = read(&set).unwrap_or(serde_json::Value::Null);
    let b = |k: &str| v.get(k).and_then(|x| x.as_bool()).unwrap_or(false); let n = |k: &str, d: f64| v.get(k).and_then(|x| x.as_f64()).unwrap_or(d);
    Some(Wothing { on: b("on"), glass: b("glass"), dark: b("dark"), accent: s(&v, "accent"), base: s(&v, "base"), card: s(&v, "card"), ink: s(&v, "ink"), tint: n("tint", 0.38), shine: n("shine", 0.65), bend: n("bend", 0.65), picture: if p > 0 { pic.to_string_lossy().into() } else { String::new() }, stamp,
        pic: p, round: v.get("round").and_then(|x| x.as_f64()), skin: s(&o, "skin"), palette: s(&o, "pr_colours"), font: s(&o, "font"), dots: o.get("dot_type").and_then(|x| x.as_bool()), solid: o.get("pr_alpha").and_then(|x| x.as_f64()), version: s(&v, "version") })
}

/// Without Wothing: the wallpaper, small and blurred, made here and kept until the wallpaper changes.
#[tauri::command]
pub async fn own_glass() -> Option<String> {
    let w = wallpaper_path()?; let dir = dirs::cache_dir()?.join("com.mon4rch.nothingexplorer"); let _ = fs::create_dir_all(&dir); let out = dir.join(format!("behind-{}.png", stamp_of(&w))); if out.exists() { return Some(out.to_string_lossy().into()); }
    let im = image::ImageReader::open(&w).ok()?.with_guessed_format().ok()?.decode().ok()?; let small = im.resize_to_fill(480, 270, image::imageops::FilterType::Triangle).blur(7.0).to_rgb8();
    if let Ok(r) = fs::read_dir(&dir) { for f in r.flatten() { if f.file_name().to_string_lossy().starts_with("behind-") { let _ = fs::remove_file(f.path()); } } } small.save(&out).ok()?; Some(out.to_string_lossy().into())
}

#[cfg(test)]
mod wothing_tests {
    use super::*;
    #[test]
    fn reads_what_wothing_says() {
        let d = std::env::temp_dir().join("ne-wothing-test"); let _ = fs::remove_dir_all(&d); fs::create_dir_all(&d).unwrap();
        assert!(look_in(&d, 0).is_none());
        // Wothing before 1.0 had no settings we know: colours still work
        fs::write(d.join("look.json"), r##"{"on":true,"dark":true,"glass":true,"accent":"#FFFFFF","base":"#2E3440","card":"#3B4252","ink":"#ECEFF4","tint":0.2,"round":0.65,"version":"1.0"}"##).unwrap();
        let w = look_in(&d, 0).unwrap(); assert!(w.on && w.skin.is_empty() && w.dots.is_none() && w.round == Some(0.65));
        fs::write(d.join("settings.json"), r#"{"skin":"43pr","pr_colours":"nord","pr_alpha":0.55,"dot_type":false,"font":"jetbrains"}"#).unwrap();
        let w = look_in(&d, 0).unwrap(); assert_eq!((w.skin.as_str(), w.palette.as_str(), w.solid, w.dots, w.font.as_str()), ("43pr", "nord", Some(0.55), Some(false), "jetbrains"));
        assert!(look_in(&d, w.stamp).is_none(), "nothing new, nothing sent");
        fs::write(d.join("settings.json"), "{ half written").unwrap(); assert!(look_in(&d, 0).unwrap().on);
    }
}
