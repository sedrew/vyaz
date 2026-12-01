/**
 * kernels.ts — the experimental WASM kernels (src/lib.rs) and their exact JS
 * mirrors, for the JS-vs-WASM comparison in bench/kernels.ts.
 *
 * Loading is synchronous (`new WebAssembly.Module(bytes)` from an inlined
 * base64 string), so an API using it can stay synchronous in Bun, Node and
 * browsers. Not wired into layout: see bench/kernels.ts for why.
 */
import { KERNELS_WASM_BASE64 } from './kernels.wasm.js';

export interface WasmKernels {
  memory: WebAssembly.Memory;
  widths: Float64Array;
  kinds: Uint8Array;
  breaks: Uint32Array;
  para: Uint32Array;
  paraW: Float64Array;
  paraOut: Uint32Array;
  text: Uint16Array;
  cmap: Uint16Array;
  adv: Float64Array;
  lclass: Uint8Array;
  rclass: Uint8Array;
  kern: Float64Array;
  breakLines(n: number, maxW: number): number;
  breakLinesBatch(nPara: number): number;
  measureUtf16(len: number, scale: number, q: number, missing: number): number;
  setRightClasses(n: number): void;
}

function decodeBase64(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  return new Uint8Array((globalThis as any).Buffer.from(b64, 'base64'));
}

let instance: WasmKernels | null = null;

/** Instantiate the kernels (once, synchronously). */
export function wasmKernels(): WasmKernels {
  if (instance) return instance;
  const mod = new WebAssembly.Module(decodeBase64(KERNELS_WASM_BASE64) as BufferSource);
  const x = new WebAssembly.Instance(mod, {}).exports as any;
  const memory: WebAssembly.Memory = x.memory;
  const buf = memory.buffer;
  instance = {
    memory,
    widths: new Float64Array(buf, x.widths_ptr(), 1 << 16),
    kinds: new Uint8Array(buf, x.kinds_ptr(), 1 << 16),
    breaks: new Uint32Array(buf, x.breaks_ptr(), 1 << 16),
    para: new Uint32Array(buf, x.para_ptr(), 2 * 4096),
    paraW: new Float64Array(buf, x.para_w_ptr(), 4096),
    paraOut: new Uint32Array(buf, x.para_out_ptr(), 4096),
    text: new Uint16Array(buf, x.text_ptr(), 1 << 16),
    cmap: new Uint16Array(buf, x.cmap_ptr(), 65536),
    adv: new Float64Array(buf, x.adv_ptr(), 1 << 16),
    lclass: new Uint8Array(buf, x.lclass_ptr(), 1 << 16),
    rclass: new Uint8Array(buf, x.rclass_ptr(), 1 << 16),
    kern: new Float64Array(buf, x.kern_ptr(), 256 * 256),
    breakLines: x.break_lines,
    breakLinesBatch: x.break_lines_batch,
    measureUtf16: x.measure_utf16,
    setRightClasses: x.set_right_classes,
  };
  return instance;
}

// ── JS mirrors ──────────────────────────────────────────────────────────

const SPACE = 1;
const HARD = 2;

/** `greedy` in lib.rs, line for line. */
export function breakLinesJs(
  w: Float64Array, k: Uint8Array, start: number, end: number, maxW: number, out: Uint32Array, o: number,
): number {
  const o0 = o;
  let lineW = 0;
  let pending = 0;
  let hasWord = false;
  for (let i = start; i < end; i++) {
    const kind = k[i];
    const wi = w[i];
    if (kind === HARD) {
      out[o++] = i + 1;
      lineW = 0;
      pending = 0;
      hasWord = false;
    } else if (kind === SPACE) {
      if (hasWord) pending += wi;
    } else {
      const cand = lineW + pending + wi;
      if (hasWord && cand > maxW) {
        out[o++] = i;
        lineW = wi;
      } else {
        lineW = cand;
      }
      pending = 0;
      hasWord = true;
    }
  }
  return o - o0;
}

/** `measure_utf16` in lib.rs, line for line (reads the JS string directly). */
export function measureJs(
  text: string, cmap: Uint16Array, adv: Float64Array, lc: Uint8Array, rc: Uint8Array, kern: Float64Array, nr: number,
  scale: number, q: number, missing: number,
): number {
  let px = 0;
  let prev = 0;
  for (let i = 0; i < text.length; i++) {
    const g = cmap[text.charCodeAt(i)];
    if (g === 0) {
      px += missing;
      prev = 0;
      continue;
    }
    const a = adv[g] * scale;
    px += q !== 0 ? Math.round(a / q) * q : a;
    if (prev !== 0) px += kern[lc[prev] * nr + rc[g]] * scale;
    prev = g;
  }
  return px;
}
