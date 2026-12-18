/**
 * kernels.ts — isolated JS vs WASM kernel costs, including the JS↔WASM
 * boundary (see experiments/wasm-kernels/). Every WASM result is checked equal to
 * its JS mirror.
 *
 *   bun run bench/kernels.ts          # also: node --experimental-strip-types bench/kernels.ts
 *
 * Line breaking (greedy, segment widths + kinds):
 *   js        — JS mirror over a Float64Array/Uint8Array
 *   wasm      — data already resident in WASM memory, one call
 *   wasm+copy — Float64Array/Uint8Array `.set()` into WASM memory, then the call
 *   batch     — 900 paragraphs × 30 segments re-broken at one width: one JS
 *               loop vs ONE wasm call for all paragraphs
 * Measure (UTF-16 → Σ advance on the 1/8 grid + class kerning, PT Sans tables):
 *   js        — reads the JS string with charCodeAt
 *   wasm      — copies the string into WASM memory (charCodeAt loop) + the call
 *   call      — an empty `measure_utf16(0)` call: the bare boundary
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as fontkit from 'fontkit';

import { wasmKernels, breakLinesJs, measureJs } from '../experiments/wasm-kernels/kernels.ts';

const K = wasmKernels();
/** repo root (overridable so a bundled copy can run under Node) */
const ROOT = process.env.VYAZ_ROOT ?? resolve(import.meta.dirname, '..');
const SAMPLES = 9;

let seed = 3;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);

/** min over SAMPLES of (ns per op), with `a` and `b` alternating sample by sample. */
function race(ops: number, fns: Record<string, () => number>): Record<string, number> {
  const best: Record<string, number> = {};
  let sink = 0;
  for (const f of Object.values(fns)) for (let i = 0; i < ops; i++) sink += f(); // warm up / JIT
  for (let s = 0; s < SAMPLES; s++) {
    for (const [name, f] of Object.entries(fns)) {
      const t = performance.now();
      for (let i = 0; i < ops; i++) sink += f();
      const ns = ((performance.now() - t) * 1e6) / ops;
      best[name] = Math.min(best[name] ?? Infinity, ns);
    }
  }
  if (sink === 0.123) console.log(sink);
  return best;
}
const fmt = (ns: number) => (ns < 1000 ? `${ns.toFixed(0)} ns` : `${(ns / 1000).toFixed(2)} µs`);

// ── line breaking ───────────────────────────────────────────────────────
function segments(n: number): { w: Float64Array; k: Uint8Array } {
  const w = new Float64Array(n);
  const k = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const space = i % 2 === 1;
    k[i] = space ? 1 : 0;
    w[i] = space ? 4.2 : 15 + rnd() * 60;
  }
  return { w, k };
}

console.log('\nline breaking — ns per call (min of 9), width = 300px');
console.log('  segments      js    wasm  wasm+copy   wasm/js  (wasm+copy)/js');
for (const n of [8, 30, 100, 1000, 10000]) {
  const { w, k } = segments(n);
  const outJs = new Uint32Array(n);
  const ops = Math.max(20, Math.floor(2e6 / n));
  K.widths.set(w);
  K.kinds.set(k);
  const cJs = breakLinesJs(w, k, 0, n, 300, outJs, 0);
  const cW = K.breakLines(n, 300);
  for (let i = 0; i < cJs; i++) if (outJs[i] !== K.breaks[i]) throw new Error('break mismatch');
  if (cJs !== cW) throw new Error('break count mismatch');
  const r = race(ops, {
    js: () => breakLinesJs(w, k, 0, n, 300, outJs, 0),
    wasm: () => K.breakLines(n, 300),
    copy: () => {
      K.widths.set(w);
      K.kinds.set(k);
      return K.breakLines(n, 300);
    },
  });
  console.log(`  ${String(n).padStart(8)} ${fmt(r.js).padStart(8)} ${fmt(r.wasm).padStart(8)} ${fmt(r.copy).padStart(9)}   ${(r.wasm / r.js).toFixed(2).padStart(6)}×   ${(r.copy / r.js).toFixed(2).padStart(6)}×`);
}

{
  // the consumer shape: 900 small paragraphs, re-broken at a new width
  const P = 900;
  const S = 30;
  const { w, k } = segments(P * S);
  K.widths.set(w);
  K.kinds.set(k);
  for (let p = 0; p < P; p++) {
    K.para[2 * p] = p * S;
    K.para[2 * p + 1] = (p + 1) * S;
    K.paraW[p] = 200;
  }
  const out = new Uint32Array(P * S);
  const jsAll = () => {
    let o = 0;
    for (let p = 0; p < P; p++) o += breakLinesJs(w, k, p * S, (p + 1) * S, 200, out, o);
    return o;
  };
  if (jsAll() !== K.breakLinesBatch(P)) throw new Error('batch mismatch');
  const r = race(200, { js: jsAll, batch: () => K.breakLinesBatch(P) });
  console.log(`\n  900 paragraphs × 30 segments, one width:  js ${fmt(r.js)}   wasm batch (1 call) ${fmt(r.batch)}   batch/js ${(r.batch / r.js).toFixed(2)}×`);
}

// ── measure ─────────────────────────────────────────────────────────────
const raw: any = (fontkit as any).create(readFileSync(resolve(ROOT, 'bench/fixtures/PT_Sans-Web-Regular.ttf')));
const cmap = K.cmap;
for (let cp = 32; cp < 0x530; cp++) if (raw.hasGlyphForCodePoint(cp)) cmap[cp] = raw.glyphForCodePoint(cp).id;
for (let g = 0; g < raw.numGlyphs; g++) {
  K.adv[g] = raw.getGlyph(g).advanceWidth;
  K.lclass[g] = g % 37;
  K.rclass[g] = g % 41;
}
for (let i = 0; i < 37 * 41; i++) K.kern[i] = rnd() < 0.15 ? Math.round((rnd() - 0.6) * 80) : 0;
K.setRightClasses(41);
const scale = 14 / 1000;
const q = 0.125;
const missing = 7;

const ALPHA = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor Привет мир AVATAR To';
function text(len: number): string {
  let s = '';
  while (s.length < len) s += ALPHA[Math.floor(rnd() * ALPHA.length)];
  return s;
}
function wasmMeasure(s: string): number {
  const t = K.text;
  const n = s.length;
  for (let i = 0; i < n; i++) t[i] = s.charCodeAt(i);
  return K.measureUtf16(n, scale, q, missing);
}

console.log('\nmeasure (advance on 1/8 grid + class kerning) — ns per string (min of 9)');
console.log('     chars      js   wasm(copy+call)   wasm/js');
for (const len of [5, 12, 30, 80, 400]) {
  const strs = Array.from({ length: 64 }, () => text(len));
  for (const s of strs) {
    const a = measureJs(s, cmap, K.adv, K.lclass, K.rclass, K.kern, 41, scale, q, missing);
    const b = wasmMeasure(s);
    if (!Object.is(a, b)) throw new Error(`measure mismatch ${a} ${b}`);
  }
  let j = 0;
  const r = race(Math.max(2000, Math.floor(4e6 / len)), {
    js: () => measureJs(strs[j++ & 63], cmap, K.adv, K.lclass, K.rclass, K.kern, 41, scale, q, missing),
    wasm: () => wasmMeasure(strs[j++ & 63]),
  });
  console.log(`  ${String(len).padStart(8)} ${fmt(r.js).padStart(8)} ${fmt(r.wasm).padStart(12)}      ${(r.wasm / r.js).toFixed(2).padStart(6)}×`);
}
const rc = race(2e6, { call: () => K.measureUtf16(0, scale, q, missing), noop: () => 0 });
console.log(`\n  bare JS→WASM call (measure_utf16 len 0): ${fmt(rc.call)}   (empty JS fn: ${fmt(rc.noop)})`);
console.log(`  module: ${KERNEL_BYTES()} bytes of wasm\n`);

function KERNEL_BYTES(): number {
  return Math.floor((readFileSync(resolve(ROOT, 'experiments/wasm-kernels/kernels.wasm.ts'), 'utf8').split("'")[1].length * 3) / 4);
}
