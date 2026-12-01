//! Experimental WASM kernels for @vyaz/core — no_std, no allocator, no
//! wasm-bindgen: fixed buffers in linear memory, raw `extern "C"` exports, so
//! the module is a few KB and needs no JS glue beyond `WebAssembly.Instance`.
//!
//! The JS side writes inputs into the exported buffers (views over
//! `memory.buffer`) and calls the kernel; nothing is allocated per call.
//!
//! Kernels (each mirrored 1:1 by a JS function in `kernels.ts` so the two
//! can be compared output-for-output):
//!
//!   - `break_lines` / `break_lines_batch` — greedy line breaking over
//!     segment widths + kinds (word / collapsible space / hard break).
//!   - `measure_utf16` — UTF-16 text → Σ advance (quantised) + pair kerning
//!     from dense precompiled tables (BMP cmap → glyph, glyph → advance,
//!     class-based kerning matrix).

#![no_std]

#[panic_handler]
fn panic(_: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// ── Buffers ──────────────────────────────────────────────────────────────

const MAX_SEG: usize = 1 << 16;
const MAX_TEXT: usize = 1 << 16;
const MAX_GLYPHS: usize = 1 << 16;
const MAX_CLASSES: usize = 256;

static mut WIDTHS: [f64; MAX_SEG] = [0.0; MAX_SEG];
static mut KINDS: [u8; MAX_SEG] = [0; MAX_SEG];
static mut BREAKS: [u32; MAX_SEG] = [0; MAX_SEG];
/// batch: per paragraph `[segStart, segEnd)` and the max width, out: break count
static mut PARA: [u32; 2 * 4096] = [0; 2 * 4096];
static mut PARA_W: [f64; 4096] = [0.0; 4096];
static mut PARA_OUT: [u32; 4096] = [0; 4096];

static mut TEXT: [u16; MAX_TEXT] = [0; MAX_TEXT];
static mut CMAP: [u16; 65536] = [0; 65536];
static mut ADV: [f64; MAX_GLYPHS] = [0.0; MAX_GLYPHS];
static mut LCLASS: [u8; MAX_GLYPHS] = [0; MAX_GLYPHS];
static mut RCLASS: [u8; MAX_GLYPHS] = [0; MAX_GLYPHS];
static mut KERN: [f64; MAX_CLASSES * MAX_CLASSES] = [0.0; MAX_CLASSES * MAX_CLASSES];
static mut N_RCLASS: u32 = 1;

macro_rules! ptr_export {
    ($name:ident, $buf:ident) => {
        #[no_mangle]
        pub extern "C" fn $name() -> *mut u8 {
            core::ptr::addr_of_mut!($buf) as *mut u8
        }
    };
}
ptr_export!(widths_ptr, WIDTHS);
ptr_export!(kinds_ptr, KINDS);
ptr_export!(breaks_ptr, BREAKS);
ptr_export!(para_ptr, PARA);
ptr_export!(para_w_ptr, PARA_W);
ptr_export!(para_out_ptr, PARA_OUT);
ptr_export!(text_ptr, TEXT);
ptr_export!(cmap_ptr, CMAP);
ptr_export!(adv_ptr, ADV);
ptr_export!(lclass_ptr, LCLASS);
ptr_export!(rclass_ptr, RCLASS);
ptr_export!(kern_ptr, KERN);

#[no_mangle]
pub extern "C" fn set_right_classes(n: u32) {
    unsafe { N_RCLASS = n }
}

// ── Line breaking ────────────────────────────────────────────────────────

/// Segment kinds (0 = word).
const SPACE: u8 = 1;
const HARD: u8 = 2;

/// Greedy breaking of segments `[start, end)` at `max_w`; writes segment
/// indices where a new line starts into `out[o..]`, returns how many.
///
/// Spaces are break opportunities and hang at the line end (CSS
/// `white-space: normal`); a word wider than the line overflows on its own
/// line. Mirrors `breakLinesJs` in kernels.ts exactly.
#[inline(always)]
unsafe fn greedy(w: *const f64, k: *const u8, start: usize, end: usize, max_w: f64, out: *mut u32, mut o: usize) -> usize {
    let o0 = o;
    let mut line_w = 0.0f64; // width of the line up to the last word (no trailing spaces)
    let mut pending = 0.0f64; // spaces after the last word
    let mut has_word = false;
    let mut i = start;
    while i < end {
        let kind = *k.add(i);
        let wi = *w.add(i);
        if kind == HARD {
            *out.add(o) = (i + 1) as u32;
            o += 1;
            line_w = 0.0;
            pending = 0.0;
            has_word = false;
        } else if kind == SPACE {
            if has_word {
                pending += wi;
            }
        } else {
            let cand = line_w + pending + wi;
            if has_word && cand > max_w {
                *out.add(o) = i as u32;
                o += 1;
                line_w = wi;
            } else {
                line_w = cand;
            }
            pending = 0.0;
            has_word = true;
        }
        i += 1;
    }
    o - o0
}

#[no_mangle]
pub extern "C" fn break_lines(n: u32, max_w: f64) -> u32 {
    unsafe {
        greedy(
            core::ptr::addr_of!(WIDTHS) as *const f64,
            core::ptr::addr_of!(KINDS) as *const u8,
            0,
            n as usize,
            max_w,
            core::ptr::addr_of_mut!(BREAKS) as *mut u32,
            0,
        ) as u32
    }
}

/// Break `n_para` paragraphs in one call: paragraph p spans segments
/// `PARA[2p]..PARA[2p+1]` at width `PARA_W[p]`; break indices are appended
/// to BREAKS, per-paragraph counts written to PARA_OUT. Returns the total.
#[no_mangle]
pub extern "C" fn break_lines_batch(n_para: u32) -> u32 {
    unsafe {
        let w = core::ptr::addr_of!(WIDTHS) as *const f64;
        let k = core::ptr::addr_of!(KINDS) as *const u8;
        let out = core::ptr::addr_of_mut!(BREAKS) as *mut u32;
        let para = core::ptr::addr_of!(PARA) as *const u32;
        let pw = core::ptr::addr_of!(PARA_W) as *const f64;
        let pout = core::ptr::addr_of_mut!(PARA_OUT) as *mut u32;
        let mut o = 0usize;
        for p in 0..n_para as usize {
            let c = greedy(w, k, *para.add(2 * p) as usize, *para.add(2 * p + 1) as usize, *pw.add(p), out, o);
            *pout.add(p) = c as u32;
            o += c;
        }
        o as u32
    }
}

// ── Measure: UTF-16 → advance sum + class kerning ────────────────────────

/// Σ over the first `len` UTF-16 units of TEXT (BMP only — the JS side
/// routes anything else elsewhere): `round(adv·scale / q)·q` (q = 0: no
/// grid) + kern(class(left), class(right))·scale. Glyph 0 (unmapped) adds
/// `missing`. Mirrors `measureJs` in kernels.ts exactly.
#[no_mangle]
pub extern "C" fn measure_utf16(len: u32, scale: f64, q: f64, missing: f64) -> f64 {
    unsafe {
        let text = core::ptr::addr_of!(TEXT) as *const u16;
        let cmap = core::ptr::addr_of!(CMAP) as *const u16;
        let adv = core::ptr::addr_of!(ADV) as *const f64;
        let lc = core::ptr::addr_of!(LCLASS) as *const u8;
        let rc = core::ptr::addr_of!(RCLASS) as *const u8;
        let kern = core::ptr::addr_of!(KERN) as *const f64;
        let nr = N_RCLASS as usize;
        let mut px = 0.0f64;
        let mut prev: usize = 0;
        for i in 0..len as usize {
            let g = *cmap.add(*text.add(i) as usize) as usize;
            if g == 0 {
                px += missing;
                prev = 0;
                continue;
            }
            let a = *adv.add(g) * scale;
            px += if q != 0.0 { round(a / q) * q } else { a };
            if prev != 0 {
                px += *kern.add(*lc.add(prev) as usize * nr + *rc.add(g) as usize) * scale;
            }
            prev = g;
        }
        px
    }
}

/// `Math.round` semantics (half up), not Rust's half-away-from-zero.
#[inline(always)]
fn round(x: f64) -> f64 {
    let f = floor(x);
    if x - f >= 0.5 { f + 1.0 } else { f }
}

#[inline(always)]
fn floor(x: f64) -> f64 {
    // no_std has no f64::floor; |x| >= 2^52 is already integral
    if !(x.abs() < 4503599627370496.0) {
        return x;
    }
    let t = x as i64 as f64;
    if t > x { t - 1.0 } else { t }
}
