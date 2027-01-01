//! Small sounds for everything you do. No recordings: each one is made at the moment it is played, never
//! twice exactly the same, and gone right after. One file, shared by Wothing OS and the Nothing apps.
//! While Wothing runs it plays for all of them, so there is one volume and one kind of sound everywhere.
#![allow(dead_code)]
use std::f32::consts::TAU;
pub const RATE: usize = 48_000;

macro_rules! kinds { ($($k:ident $n:literal $p:literal,)*) => {
    #[derive(Clone, Copy, PartialEq, Eq, Debug)] #[repr(u8)] pub enum Kind { $($k),* }
    impl Kind {
        pub const ALL: &'static [Kind] = &[$(Kind::$k),*];
        pub fn name(self) -> &'static str { match self { $(Kind::$k => $n),* } }
        /// When several things happen at once only the most telling one is heard.
        pub fn rank(self) -> u8 { match self { $(Kind::$k => $p),* } }
        pub fn from(n: &str) -> Option<Kind> { match n { $($n => Some(Kind::$k),)* _ => None } }
        pub fn at(i: usize) -> Option<Kind> { Kind::ALL.get(i).copied() }
    } } }
kinds! {
    Press "press" 0, Tap "tap" 1, Key "key" 1, Space "space" 1, Back "back" 1, Enter "enter" 2, Tick "tick" 2, Pick "pick" 2, On "on" 3, Off "off" 3,
    Open "open" 3, Close "close" 3, Tab "tab" 4, Untab "untab" 4, Grab "grab" 3, Drop "drop" 4, Min "min" 4, Rise "rise" 4, Max "max" 4, Land "land" 4, Leave "leave" 4, Go "go" 4,
    Copy "copy" 5, Paste "paste" 5, Undo "undo" 5, Redo "redo" 5, New "new" 5, Launch "launch" 5, Pin "pin" 5, Unpin "unpin" 5, Theme "theme" 5, Shot "shot" 5,
    Save "save" 6, Delete "delete" 6, Done "done" 6, Fail "fail" 7, Plug "plug" 6, Unplug "unplug" 6, News "news" 6, Bye "bye" 8,
}
pub const KITS: [(&str, &str); 4] = [("nothing", "Nothing"), ("drops", "Drops"), ("wood", "Wood"), ("keys", "Switches")];

// ------------------------------------------------------------------ making them
struct Rng(u32);
impl Rng { fn f(&mut self) -> f32 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 17; self.0 ^= self.0 << 5; self.0 as f32 / u32::MAX as f32 * 2.0 - 1.0 } }
/// A two-pole band: noise through it sounds like the thing that was touched.
struct Band { a: f32, b: f32, g: f32, y1: f32, y2: f32 }
impl Band { fn new(f: f32, q: f32) -> Band { let w = TAU * (f / RATE as f32).min(0.45); let r = (-w / (2.0 * q)).exp(); Band { a: 2.0 * r * w.cos(), b: -r * r, g: (1.0 - r * r) * 0.5, y1: 0.0, y2: 0.0 } } fn run(&mut self, x: f32) -> f32 { let y = self.g * x + self.a * self.y1 + self.b * self.y2; self.y2 = self.y1; self.y1 = y; y } }
struct Pen<'a> { o: Vec<f32>, r: Rng, kit: &'a str, bend: f32 }
impl Pen<'_> {
    fn at(&mut self, ms: f32, len: f32, mut f: impl FnMut(f32, &mut Rng) -> f32) { let a = (ms * RATE as f32 / 1000.0) as usize; let n = (len * RATE as f32) as usize; if self.o.len() < a + n { self.o.resize(a + n, 0.0); } let (o, r) = (&mut self.o, &mut self.r); for i in 0..n { let t = i as f32 / RATE as f32; let end = ((n - i) as f32 / 96.0).min(1.0); o[a + i] += f(t, r) * end; } }
    /// The touch: a few milliseconds of filtered noise with a small body under it.
    fn click(&mut self, ms: f32, hi: f32, g: f32) {
        let hi = hi * self.bend; let g = if self.kit == "keys" { g * 0.64 } else { g }; match self.kit {
            "drops" => { let f0 = 620.0 * hi; let mut p = 0.0; self.at(ms, 0.045, |t, _| { let f = f0 * (1.0 + 9.0 * t); p += f / RATE as f32; (p * TAU).sin() * (t * 900.0).min(1.0) * (-t * 95.0).exp() * g * 0.62 }); }
            "wood" => { let mut b = Band::new(1150.0 * hi, 5.0); let mut p = 0.0; let f = 390.0 * hi; self.at(ms, 0.06, |t, r| { p += f / RATE as f32; b.run(r.f()) * (-t * 260.0).exp() * g * 2.6 + (p * TAU).sin() * (t * 2500.0).min(1.0) * (-t * 80.0).exp() * g * 0.42 }); }
            "keys" => { let (mut b, mut c) = (Band::new(2300.0 * hi, 2.2), Band::new(5200.0 * hi, 3.0)); let mut p = 0.0; self.at(ms, 0.05, |t, r| { let n = r.f(); let d = (150.0 + 60.0 * (-t * 160.0).exp()) * hi; p += d / RATE as f32; b.run(n) * (-t * 230.0).exp() * g * 3.0 + c.run(n) * (-t * 520.0).exp() * g * 2.4 + (p * TAU).sin() * (t * 1500.0).min(1.0) * (-t * 75.0).exp() * g * 0.55 }); }
            _ => { let mut b = Band::new(3100.0 * hi, 2.6); let mut p = 0.0; self.at(ms, 0.035, |t, r| { let f = (820.0 + 900.0 * (-t * 420.0).exp()) * hi; p += f / RATE as f32; b.run(r.f()) * (-t * 620.0).exp() * g * 2.2 + (p * TAU).sin() * (t * 3000.0).min(1.0) * (-t * 170.0).exp() * g * 0.50 }); } }
    }
    /// A note, in steps above a low D. All of them fit together, whatever happens at once.
    fn note(&mut self, ms: f32, step: f32, g: f32, len: f32) { self.slide(ms, step, step, g, len) }
    fn slide(&mut self, ms: f32, from: f32, to: f32, g: f32, len: f32) {
        let hz = |s: f32| 587.33 * 2f32.powf(s / 12.0); let (a, b) = (hz(from) * self.bend, hz(to) * self.bend); let k = self.kit; let (dec, at) = match k { "drops" => (5.2, 260.0), "wood" => (6.8, 1600.0), "keys" => (7.4, 700.0), _ => (6.2, 520.0) }; let (mut p, mut q, mut s) = (0f32, 0f32, 0f32);
        self.at(ms, len, |t, _| { let u = t / len; let f = a * (b / a).powf((u * 2.2).min(1.0)); let f = if k == "drops" { f * (1.0 - 0.30 * (-t * 70.0).exp()) } else { f }; p = (p + f / RATE as f32).fract(); let over = match k { "wood" => 3.93, "keys" => 2.0, "drops" => 2.0, _ => 3.0 }; q = (q + f * over / RATE as f32).fract(); s = (s + f * 1.004 / RATE as f32).fract(); let e = (t * at).min(1.0) * (-u * dec).exp(); let sin = |p: f32| (p * TAU).sin();
            let v = match k { "wood" => sin(p) + 0.30 * sin(q) * (-t * 60.0).exp(), "drops" => 0.9 * sin(p) + 0.10 * sin(q), "keys" => 0.72 * sin(p) + 0.30 * sin(q) * (-t * 14.0).exp(), _ => 0.60 * sin(p) + 0.34 * sin(s) + 0.11 * sin(q) * (-t * 24.0).exp() }; v * e * g * 0.95 });
    }
    /// Something opens or closes: one low, round tone that swells and fades. No click, no hiss, nothing to startle at.
    fn soft(&mut self, ms: f32, from: f32, to: f32, g: f32, len: f32) {
        let hz = |s: f32| 587.33 * 2f32.powf(s / 12.0); let (a, b) = (hz(from) * self.bend, hz(to) * self.bend); let (up, warm) = match self.kit { "wood" => (0.014, 0.05), "drops" => (0.020, 0.0), "keys" => (0.018, 0.08), _ => (0.026, 0.10) }; let mut p = 0f32;
        self.at(ms, len, |t, _| { let u = t / len; let x = u * u * (3.0 - 2.0 * u); p = (p + a * (b / a).powf(x) / RATE as f32).fract(); let w = p * TAU; let swell = 0.5 - 0.5 * (std::f32::consts::PI * (t / up).min(1.0)).cos(); let fade = 0.5 + 0.5 * (std::f32::consts::PI * u).cos(); (w.sin() + warm * (w * 2.0).sin()) * swell * fade * fade * g });
    }
    /// Air moving past: something large opens, closes or flies.
    fn air(&mut self, ms: f32, from: f32, to: f32, g: f32, len: f32) { let (mut y1, mut y2) = (0.0, 0.0); let g = g * match self.kit { "drops" => 0.8, "wood" => 0.55, "keys" => 0.7, _ => 0.75 }; self.at(ms, len, |t, r| { let u = t / len; let f = from * (to / from).powf(u); let w = TAU * f / RATE as f32; let q = (-w / 1.8).exp(); let y = (1.0 - q * q) * 0.5 * r.f() + 2.0 * q * w.cos() * y1 - q * q * y2; y2 = y1; y1 = y; y * (u * std::f32::consts::PI).sin().powi(2) * g * 0.42 }); }
}
/// One sound, mono. `v` is where on a scale it sits (sliders, volume), `seed` makes repeats differ a little.
pub fn make(kit: &str, k: Kind, v: f32, seed: u32) -> Vec<f32> {
    let mut r = Rng(seed.wrapping_mul(2654435761) | 1); for _ in 0..4 { r.f(); } let loose = if matches!(k, Kind::Key | Kind::Space | Kind::Back | Kind::Enter) { 0.055 } else { 0.012 }; let bend = 1.0 + r.f() * loose; let v = v.clamp(0.0, 1.0); let mut p = Pen { o: vec![], r, kit, bend };
    let scale = [0.0, 2.0, 4.0, 7.0, 9.0]; let on = |v: f32| { let i = (v * 10.0).round() as usize; scale[i % 5] + 12.0 * (i / 5) as f32 };
    match k {
        Kind::Press => p.click(0.0, 0.86, 0.20), Kind::Tap => p.click(0.0, 1.10, 0.34),
        Kind::Key => p.click(0.0, 1.0, 0.24), Kind::Space => p.click(0.0, 0.72, 0.28), Kind::Back => p.click(0.0, 1.26, 0.22), Kind::Enter => { p.click(0.0, 0.66, 0.34); p.note(6.0, 0.0, 0.10, 0.10); }
        Kind::Tick => { p.click(0.0, 1.05 + 0.5 * v, 0.15); p.note(0.0, on(v), 0.10, 0.07); } Kind::Pick => { p.click(0.0, 1.15, 0.24); p.note(2.0, 7.0, 0.12, 0.09); }
        Kind::On => { p.click(0.0, 1.0, 0.30); p.note(4.0, 4.0, 0.17, 0.10); p.note(52.0, 11.0, 0.21, 0.16); } Kind::Off => { p.click(0.0, 0.92, 0.28); p.note(4.0, 11.0, 0.15, 0.09); p.note(52.0, 4.0, 0.17, 0.14); }
        Kind::Open => { p.soft(0.0, -12.0, -8.0, 0.105, 0.17); } Kind::Close => { p.soft(0.0, -9.0, -13.0, 0.080, 0.15); }
        Kind::Tab => { p.click(0.0, 1.05, 0.16); p.soft(0.0, -8.0, -5.0, 0.070, 0.13); } Kind::Untab => { p.click(0.0, 0.86, 0.15); p.soft(0.0, -5.0, -10.0, 0.065, 0.13); }
        Kind::Grab => { p.click(0.0, 1.2, 0.22); p.slide(0.0, -5.0, 2.0, 0.11, 0.09); } Kind::Drop => { p.click(0.0, 0.70, 0.34); p.slide(0.0, -5.0, -12.0, 0.22, 0.12); }
        Kind::Min => { p.soft(0.0, -8.0, -13.0, 0.085, 0.18); } Kind::Rise => { p.soft(0.0, -13.0, -8.0, 0.090, 0.18); } Kind::Max => { p.soft(0.0, -13.0, -5.0, 0.095, 0.20); }
        Kind::Land => { p.soft(0.0, -12.0, -10.0, 0.085, 0.24); } Kind::Leave => { p.soft(0.0, -10.0, -14.0, 0.080, 0.20); } Kind::Go => { p.click(0.0, 0.95, 0.12); p.soft(0.0, -8.0, -5.0, 0.060, 0.11); }
        Kind::Copy => { p.click(0.0, 1.25, 0.26); p.click(54.0, 1.45, 0.24); p.note(54.0, 12.0, 0.09, 0.08); } Kind::Paste => { p.click(0.0, 1.35, 0.20); p.click(48.0, 0.80, 0.32); p.note(48.0, 0.0, 0.14, 0.12); }
        Kind::Undo => { p.note(0.0, 9.0, 0.14, 0.09); p.note(46.0, 4.0, 0.14, 0.09); p.note(92.0, 0.0, 0.14, 0.13); } Kind::Redo => { p.note(0.0, 0.0, 0.14, 0.09); p.note(46.0, 4.0, 0.14, 0.09); p.note(92.0, 9.0, 0.14, 0.13); }
        Kind::New => { p.click(0.0, 1.0, 0.24); p.note(4.0, 0.0, 0.14, 0.11); p.note(58.0, 9.0, 0.17, 0.20); } Kind::Launch => { p.click(0.0, 0.90, 0.12); p.soft(0.0, -12.0, -12.0, 0.085, 0.20); p.soft(75.0, -5.0, -5.0, 0.075, 0.26); }
        Kind::Pin => { p.click(0.0, 0.8, 0.40); p.note(0.0, 12.0, 0.14, 0.10); p.note(40.0, 16.0, 0.10, 0.16); } Kind::Unpin => { p.click(0.0, 1.3, 0.28); p.slide(0.0, 14.0, 2.0, 0.13, 0.12); }
        Kind::Theme => { p.air(0.0, 500.0, 3200.0, 0.16, 0.42); for (i, s) in [0.0, 4.0, 7.0, 11.0, 14.0].iter().enumerate() { p.note(i as f32 * 44.0, *s, 0.11, 0.30); } } Kind::Shot => { p.click(0.0, 1.3, 0.40); p.click(26.0, 1.0, 0.26); p.click(86.0, 0.75, 0.42); }
        Kind::Save => { p.click(0.0, 0.85, 0.32); p.note(8.0, 7.0, 0.15, 0.12); p.note(70.0, 12.0, 0.18, 0.28); } Kind::Delete => { for i in 0..5 { let j = p.r.f(); p.click(i as f32 * 24.0 + j * 7.0, 1.35 - i as f32 * 0.14, 0.27 - i as f32 * 0.03); } p.air(0.0, 2600.0, 420.0, 0.24, 0.18); p.slide(110.0, -3.0, -14.0, 0.24, 0.15); }
        Kind::Done => { for (i, s) in [0.0, 4.0, 7.0, 12.0].iter().enumerate() { p.note(i as f32 * 66.0, *s, 0.15 + 0.012 * i as f32, 0.16 + if i == 3 { 0.30 } else { 0.0 }); } } Kind::Fail => { p.click(0.0, 0.6, 0.30); p.note(0.0, -8.0, 0.23, 0.12); p.note(96.0, -9.0, 0.23, 0.20); }
        Kind::Plug => { p.click(0.0, 0.8, 0.36); p.note(20.0, 0.0, 0.16, 0.13); p.note(92.0, 7.0, 0.19, 0.26); } Kind::Unplug => { p.click(0.0, 1.1, 0.30); p.note(20.0, 7.0, 0.16, 0.13); p.note(92.0, 0.0, 0.17, 0.22); }
        Kind::News => { p.note(0.0, 7.0, 0.19, 0.28); p.note(110.0, 12.0, 0.21, 0.28); p.note(220.0, 19.0, 0.17, 0.60); } Kind::Bye => { for (i, s) in [0.0, -5.0, -8.0, -12.0].iter().enumerate() { p.soft(i as f32 * 110.0, *s, *s, 0.075, 0.34); } }
    }
    p.o
}
/// Everything about how it should sound right now.
#[derive(Clone, Debug, PartialEq)] pub struct Set { pub on: bool, pub kit: String, pub vol: f32 }
impl Default for Set { fn default() -> Set { Set { on: true, kit: "nothing".into(), vol: 0.5 } } }

#[cfg(windows)] pub use player::*;
#[cfg(windows)] mod player {
    use super::*;
    use std::sync::{atomic::*, mpsc::*, Mutex, OnceLock};
    use windows::{core::*, Win32::{Foundation::*, Media::Audio::*, System::{Com::*, SystemInformation::GetTickCount64, Threading::*}, UI::WindowsAndMessaging::*}};
    pub static SET: Mutex<Option<Set>> = Mutex::new(None); static UNTIL: AtomicU64 = AtomicU64::new(0); static LAST: Mutex<(u64, u8, u8)> = Mutex::new((0, 0, 255)); static SEED: AtomicU32 = AtomicU32::new(77);
    pub fn configure(s: Set) { *SET.lock().unwrap() = Some(s); }
    /// Our own sound is in the speakers at this moment (the glyph looks away from it).
    pub fn ringing() -> bool { (unsafe { GetTickCount64() }) < UNTIL.load(Ordering::Relaxed) }
    /// The message other Nothing apps send to Wothing when they want something heard.
    pub fn message() -> u32 { static M: OnceLock<u32> = OnceLock::new(); *M.get_or_init(|| unsafe { RegisterWindowMessageW(w!("WothingSound")) }) }
    pub fn pack(k: Kind, v: f32, pan: f32) -> (usize, isize) { (k as usize, ((v.clamp(0.0, 1.0) * 1000.0) as isize) | ((pan.clamp(-1.0, 1.0) * 100.0 + 100.0) as isize) << 12) }
    pub fn unpack(w: usize, l: isize) -> Option<(Kind, f32, f32)> { Kind::at(w).map(|k| (k, (l & 0xfff) as f32 / 1000.0, ((l >> 12) & 0xff) as f32 / 100.0 - 1.0)) }
    /// Where the pointer is, from the left of the screen to the right: a sound comes a little from there.
    pub fn pan() -> f32 { unsafe { let mut p = POINT::default(); let _ = GetCursorPos(&mut p); let (x, w) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1)); (((p.x - x) as f32 / w as f32) * 2.0 - 1.0) * 0.45 } }
    /// Heard through Wothing when it runs, otherwise played right here.
    pub fn say(k: Kind, v: f32) { let pan = pan(); unsafe { if let Ok(h) = FindWindowW(w!("Wothing.Shell"), None) { if !h.is_invalid() { let (w, l) = pack(k, v, pan); if PostMessageW(Some(h), message(), WPARAM(w), LPARAM(l)).is_ok() { return; } } } } play(k, v, pan) }
    pub fn play(k: Kind, v: f32, pan: f32) { let s = SET.lock().unwrap().clone().unwrap_or_default(); if s.on { play_as(&s, k, v, pan) } }
    pub fn play_as(s: &Set, k: Kind, v: f32, pan: f32) {
        if s.vol <= 0.001 { return; } let t = unsafe { GetTickCount64() }; { let mut l = LAST.lock().unwrap(); let gap = t - l.0.min(t); let r = k.rank(); if gap < 18 && r <= l.1 || gap < 140 && l.1 >= 4 && r < l.1 && r != 1 || gap < 240 && r > 2 && l.2 == k as u8 { return; } *l = (t, r, k as u8); }
        UNTIL.fetch_max(t + 260, Ordering::Relaxed); let g = s.vol.powf(1.3) * 2.0; let clip = Ask { kit: s.kit.clone(), k, v, seed: SEED.fetch_add(1, Ordering::Relaxed), l: g * (1.0 - pan.max(0.0) * 0.8), r: g * (1.0 + pan.min(0.0) * 0.8) };
        static TX: Mutex<Option<Sender<Ask>>> = Mutex::new(None); let mut tx = TX.lock().unwrap(); let clip = match tx.as_ref() { Some(q) => match q.send(clip) { Ok(()) => return, Err(e) => e.0 }, None => clip }; let (a, b) = channel(); let _ = a.send(clip); *tx = Some(a); let _ = std::thread::Builder::new().name("sound".into()).stack_size(256 << 10).spawn(move || { unsafe { let _ = CoInitializeEx(None, COINIT_MULTITHREADED); let mut n = 0u32; let _ = AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut n); while speak(&b).is_err() { while b.recv_timeout(std::time::Duration::from_millis(1500)).is_ok() {} /* no speakers right now: what came meanwhile is old news */ match b.recv() { Ok(_) => {} Err(_) => return } } } });
    }
    struct Ask { kit: String, k: Kind, v: f32, seed: u32, l: f32, r: f32 }
    impl Ask { fn made(self) -> Clip { let w = make(&self.kit, self.k, self.v, self.seed); UNTIL.fetch_max(unsafe { GetTickCount64() } + 90 + (w.len() * 1000 / RATE) as u64, Ordering::Relaxed); Clip { w, at: 0, l: self.l, r: self.r } } }
    struct Clip { w: Vec<f32>, at: usize, l: f32, r: f32 }
    #[link(name = "avrt")] unsafe extern "system" { fn AvSetMmThreadCharacteristicsW(t: PCWSTR, i: *mut u32) -> *mut core::ffi::c_void; }
    /// Speakers are opened for the first sound, rest after a second and a half of silence, and are let go after twenty.
    unsafe fn speak(q: &Receiver<Ask>) -> Result<()> { unsafe {
        let mut on: Vec<Clip> = vec![]; loop {
            if on.is_empty() { match q.recv() { Ok(c) => on.push(c.made()), Err(_) => return Ok(()) } }
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?; let c: IAudioClient = en.GetDefaultAudioEndpoint(eRender, eConsole)?.Activate(CLSCTX_ALL, None)?; if let Ok(c2) = c.cast::<IAudioClient2>() { let p = AudioClientProperties { cbSize: std::mem::size_of::<AudioClientProperties>() as u32, bIsOffload: false.into(), eCategory: AudioCategory_SoundEffects, Options: AUDCLNT_STREAMOPTIONS_NONE }; let _ = c2.SetClientProperties(&p); }
            let f = WAVEFORMATEX { wFormatTag: 3, nChannels: 2, nSamplesPerSec: RATE as u32, nAvgBytesPerSec: RATE as u32 * 8, nBlockAlign: 8, wBitsPerSample: 32, cbSize: 0 }; c.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_EVENTCALLBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, 200_000, 0, &f, None)?;
            let ev = Owned::new(CreateEventW(None, false, false, None)?); c.SetEventHandle(*ev)?; let size = c.GetBufferSize()?; let out: IAudioRenderClient = c.GetService()?; let mut run = false; let mut still = 0u32;
            loop {
                while let Ok(x) = q.try_recv() { if on.len() < 12 { on.push(x.made()); } }
                if on.is_empty() && still > RATE as u32 * 3 / 2 { if run { c.Stop()?; let _ = c.Reset(); run = false; } match q.recv_timeout(std::time::Duration::from_secs(20)) { Ok(x) => { on.push(x.made()); still = 0; } Err(RecvTimeoutError::Timeout) => break, Err(_) => return Ok(()) } }
                let n = size - c.GetCurrentPadding()?; if n > 0 { let p = out.GetBuffer(n)? as *mut f32; let b = std::slice::from_raw_parts_mut(p, n as usize * 2); b.fill(0.0); if on.is_empty() { still += n; } else { still = 0; } for x in on.iter_mut() { for i in b.chunks_exact_mut(2) { let Some(s) = x.w.get(x.at) else { break }; i[0] += s * x.l; i[1] += s * x.r; x.at += 1; } } on.retain(|x| x.at < x.w.len()); for s in b.iter_mut() { let a = s.abs(); if a > 0.7 { *s = s.signum() * (0.7 + 0.3 * ((a - 0.7) / 0.3).tanh()); } } out.ReleaseBuffer(n, 0)?; }
                if !run { c.Start()?; run = true; } if WaitForSingleObject(*ev, 400) == WAIT_TIMEOUT { c.GetCurrentPadding()?; }
            }
        }
    } }
}
#[cfg(not(windows))] pub fn say(_: Kind, _: f32) {}
#[cfg(not(windows))] pub fn configure(_: Set) {}

#[cfg(test)] mod tests { use super::*;
    #[test] fn every_sound_is_short_soft_and_clean() { for (kit, _) in KITS { for k in Kind::ALL { for (v, seed) in [(0.0, 1), (0.5, 9), (1.0, 77)] { let w = make(kit, *k, v, seed); let n = format!("{kit} {}", k.name()); assert!(w.len() > 700 && w.len() < RATE, "{n} {}", w.len()); assert!(w.iter().all(|x| x.is_finite()), "{n}"); let pk = w.iter().fold(0f32, |a, x| a.max(x.abs())); assert!(pk > 0.02 && pk < 0.75, "{n} peak {pk}"); assert!(w[w.len() - 1].abs() < 0.004 && w[0].abs() < 0.12, "{n} ends"); } } } }
    #[test] fn names_go_round() { for k in Kind::ALL { assert_eq!(Kind::from(k.name()), Some(*k)); assert_eq!(Kind::at(*k as usize), Some(*k)); } assert_ne!(make("nothing", Kind::Tap, 0.0, 1), make("nothing", Kind::Tap, 0.0, 2)); }
}
