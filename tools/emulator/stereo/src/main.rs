//! What an effect file does with left and right, in Ziddle's C674x emulator. Driven by build/measure_stock_stereo.py.
//!
//! zdlstereo extract UPDATER.exe DIR             the program image and every factory effect of a Zoom updater
//! zdlstereo FILE.ZDL SECONDS OFF raw0,raw1,...  four lines, one per input (the same signal on both sides, on the
//!                                               left only, on the right only, turned over on the right):
//!   L energy, R energy, sum, difference, change from the input, input energy, L x dry L, R x dry R
//!
//! FW=program.bin  the pedal's own firmware answers the effect's calls (without it, set EDIT=0)
//! EDIT=0          put the knobs (value x 0.01) straight into params instead of running the effect's handlers
//! ZEROS=1         memory nothing models reads as zero
//! KINDS=012       only these inputs; the others print zeros
use ziddle_effect_emulator::engine::AudioEngine;
use ziddle_effect_emulator::runtime::LoadInputs;
const BUDGET: u64 = 40_000_000;
fn go(bytes: &[u8], raws: &[f32], secs: usize, off: usize, kind: usize, edit: bool, fw: Option<&std::sync::Arc<ziddle_effect_emulator::firmware::body::Environment>>) -> Result<([f64; 8], u64, String), String> {
    let mut eng = AudioEngine::load(bytes, raws, if fw.is_some() { ziddle_effect_emulator::runtime::UNITY_PARAM_TRIM } else { 100.0 }, BUDGET, match fw { Some(f) => LoadInputs::new(None, Some(f), Default::default()), None => LoadInputs::hermetic() }).map_err(|e| format!("load: {e}"))?;
    let mut note = String::new();
    let host = eng.host_mut();
    if std::env::var("ZEROS").is_ok() { host.set_lenient_memory(true); }
    host.load_patch(off == 0).map_err(|e| format!("patch: {e}"))?;
    if edit { match host.run_edit_handlers() {
        Ok(_) => { let (called, failed) = host.edit_failures(); if !failed.is_empty() { note = format!("{} of {} handlers failed: {:?}", failed.len(), called, failed.first()); } }
        Err(e) => note = format!("edits: {e}"),
    } }
    if !edit { host.set_parameters(raws, 100.0).map_err(|e| format!("knobs: {e}"))?; }
    let mut e = [0f64; 8];
    let (mut rnd, mut lp, mut un) = (1u32, 0f32, 0u64);
    let (mut inp, mut out) = ([0f32; 16], [0f32; 16]);
    for n in (0..(off + secs) * 44100).step_by(8) {
        if off > 0 && n >= off * 44100 && n < off * 44100 + 8 { host.dispatch_onf(true).map_err(|e| format!("on: {e}"))?; }
        for f in 0..8 {
            rnd = rnd.wrapping_mul(1664525).wrapping_add(1013904223);
            let w = rnd as i32 as f32 / 2147483648.0;
            let t = (n + f) % 22050;
            let env = if t < 9000 { 1.0 - t as f32 / 9000.0 } else { 0.0 };
            lp += 0.2 * (w - lp);
            let x = 0.6 * lp * env;
            inp[f] = if kind == 2 { 0.0 } else { x };
            inp[f + 8] = match kind { 1 => 0.0, 3 => -x, _ => x };
        }
        let h = host.process_into_realtime(&inp, &mut out).map_err(|e| format!("block {}: {e}", n / 8))?;
        un += h.unimplemented_total();
        if n >= off * 44100 { for f in 0..8 {
            let (l, r) = (out[f] as f64, out[f + 8] as f64);
            let (a, b) = (inp[f] as f64, inp[f + 8] as f64);
            e[0] += l * l; e[1] += r * r; e[2] += (l + r) * (l + r) / 2.0; e[3] += (l - r) * (l - r) / 2.0;
            e[4] += (l - a).powi(2) + (r - b).powi(2); e[5] += a * a + b * b;
            e[6] += l * a; e[7] += r * b;
        } }
    }
    Ok((e, un, note))
}
/// extract UPDATER.exe DIR: the program image and every factory effect, read only
fn extract(updater: &str, dir: &str) {
    use ziddle_firmware::updaters::{firmware_image, ArchiveMember};
    let members = [ArchiveMember { name: "updater.exe".into(), bytes: std::fs::read(updater).expect("updater") }];
    let program = firmware_image(&members).expect("no program image");
    std::fs::write(format!("{dir}/program.bin"), &program.bytes).unwrap();
    println!("program {} bytes", program.bytes.len());
    let image = ziddle_firmware::images::image::FirmwareImage::parse(&members[0].bytes).expect("effect store");
    let names: Vec<String> = image.effects().map(|e| e.name.clone()).collect();
    for n in &names { std::fs::write(format!("{dir}/{n}"), image.extract(n).unwrap()).unwrap(); }
    println!("{} effects", names.len());
}
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a[1] == "extract" { return extract(&a[2], &a[3]); }
    let fw = std::env::var("FW").ok().map(|p| ziddle_firmware_environment::load(std::path::Path::new(&p)).unwrap_or_else(|e| { eprintln!("ERR firmware: {e}"); std::process::exit(3) }));
    let bytes = std::fs::read(&a[1]).expect("file");
    let raws: Vec<f32> = a[4].split(',').filter_map(|s| s.parse().ok()).collect();
    let edit = std::env::var("EDIT").map_or(true, |v| v != "0");
    for kind in 0..4 {
        if std::env::var("KINDS").is_ok_and(|k| !k.contains(&kind.to_string())) { println!("0 0 0 0 0 0 0 0"); continue; }
        match go(&bytes, &raws, a[2].parse().unwrap(), a[3].parse().unwrap(), kind, edit, fw.as_ref()) {
            Ok((e, un, note)) => { println!("{}", e.iter().map(|v| format!("{v:.9e}")).collect::<Vec<_>>().join(" ")); if un > 0 || !note.is_empty() { eprintln!("kind {kind}: unimplemented {un}; {note}"); } }
            Err(m) => { eprintln!("ERR kind {kind}: {m}"); std::process::exit(2); }
        }
    }
}
