/**
 * consumer.ts — the access pattern of a slide-deck exporter: many small text
 * boxes, each measured many times (intrinsic width, a sweep of candidate
 * widths, autofit), plus small tables.
 *
 *   bun run bench/consumer.ts
 *   CONSUMER_FRAMES=300 CONSUMER_MODE=browser bun run bench/consumer.ts
 *
 * Scenarios (min of N passes; `cold` salts every paragraph so nothing is cached from an earlier pass, PT Sans from bench/fixtures, deterministic text
 * drawn from a lorem vocabulary):
 *
 *   deck     — CONSUMER_FRAMES text frames × 2–5 short paragraphs, each frame
 *              laid out 18× (2 intrinsic, 12 widths, 4 autofit at a height).
 *              Fresh frame objects per call, content repeats across the 18.
 *   unique   — a unique ~30-word paragraph: prepare + layout at 2 widths.
 *   novel    — the same with words never seen before (shaping not cached).
 *   rewrap   — an already-prepared ~30-word paragraph at a new width.
 *   tables   — CONSUMER_TABLES small tables (4–8 rows × 3–6 cols) laid out 3×
 *              at different widths.
 *   fixedtables — the same tables with explicit `columnWidths`.
 *   shapes   — fontkit layout() calls per deck pass (cold / warm).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fontMetricsProvider } from '../packages/core/src/measure/FontMetricsProvider.js';
import { layoutTextFrame } from '../packages/core/src/layout/TextFrameLayoutEngine.js';
import { layoutTableFrame } from '../packages/core/src/layout/TableLayoutEngine.js';
import type { TextFrame, Paragraph, TextRun } from '../packages/core/src/types/Document.js';
import type { TableFrame, TableRow } from '../packages/core/src/types/TableTypes.js';

const FIX = resolve(import.meta.dir, 'fixtures');
const reg = (file: string, weight: string, style: string) =>
  fontMetricsProvider.registerFont('PT Sans', { weight, style } as any, readFileSync(`${FIX}/${file}`));
await reg('PT_Sans-Web-Regular.ttf', 'normal', 'normal');
await reg('PT_Sans-Web-Bold.ttf', 'bold', 'normal');
await reg('PT_Sans-Web-Italic.ttf', 'normal', 'italic');
await reg('PT_Sans-Web-BoldItalic.ttf', 'bold', 'italic');

const MODE = (process.env.CONSUMER_MODE ?? 'office') as 'office' | 'browser';
const FRAMES = Number(process.env.CONSUMER_FRAMES ?? 900);
const TABLES = Number(process.env.CONSUMER_TABLES ?? 60);
const PASSES = Number(process.env.CONSUMER_PASSES ?? 5);

const WORDS = ('lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore '
  + 'magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat '
  + 'duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat '
  + 'cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum Revenue Growth Q3 2025 +12.5% '
  + 'market share overview strategy roadmap').split(' ');

// deterministic PRNG
let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const words = (n: number) => Array.from({ length: n }, () => pick(WORDS)).join(' ');

const SIZES = [10, 12, 14, 16, 18, 24, 28];

function makeFrameSpec(f: number, salt: string) {
  seed = f * 7919 + 17;
  const paras: Paragraph[] = [];
  const np = 2 + Math.floor(rnd() * 4);
  const size = pick(SIZES);
  for (let p = 0; p < np; p++) {
    const children: TextRun[] = [];
    const nr = rnd() < 0.3 ? 2 : 1;
    for (let r = 0; r < nr; r++) {
      children.push({
        type: 'text',
        text: (r === 0 ? salt : '') + words(3 + Math.floor(rnd() * 12)) + (r < nr - 1 ? ' ' : ''),
        fontFamily: 'PT Sans',
        fontSize: p === 0 && np > 2 ? size + 4 : size,
        fontWeight: r === 1 ? 'bold' : 'normal',
        fontStyle: 'normal',
        color: '#222',
      } as TextRun);
    }
    paras.push({
      style: { alignment: pick(['left', 'left', 'center', 'justify'] as const), lineHeight: 1.0, spaceBefore: 0, spaceAfter: p < np - 1 ? 4 : 0, ...(rnd() < 0.3 ? { listStyle: { type: 'bullet' } } : {}) } as any,
      children,
    });
  }
  return { paras, w0: 200 + Math.floor(rnd() * 400) };
}

// Fresh objects per call, like a consumer re-building the input each time.
const cloneFrame = (spec: { paras: Paragraph[] }, extra: Partial<TextFrame>): TextFrame => ({
  wrap: true,
  paragraphs: spec.paras.map((p) => ({ style: { ...p.style }, children: p.children.map((c) => ({ ...c })) })),
  ...extra,
});

function deckPass(salt: string): number {
  const specs = Array.from({ length: FRAMES }, (_, f) => makeFrameSpec(f, salt));
  const t = performance.now();
  for (const spec of specs) {
    // 2 intrinsic measurements
    layoutTextFrame(cloneFrame(spec, { wrap: false }), { mode: MODE });
    layoutTextFrame(cloneFrame(spec, { wrap: false }), { mode: MODE });
    // 12 candidate widths
    for (let k = 0; k < 12; k++) layoutTextFrame(cloneFrame(spec, { width: spec.w0 * (1 - 0.04 * k) }), { mode: MODE });
    // 4 autofit probes at a tight height
    for (let k = 0; k < 4; k++) layoutTextFrame(cloneFrame(spec, { width: spec.w0 * (0.6 + 0.1 * k), height: 60 }), { mode: MODE, autofit: true });
  }
  return performance.now() - t;
}

let uniqueCounter = 0;
// Pseudo-words never seen before (no shaping cache can help): letters drawn at random.
let novelSeed = 0x9e3779b9;
const xorshift = () => {
  novelSeed ^= novelSeed << 13;
  novelSeed ^= novelSeed >>> 17;
  novelSeed ^= novelSeed << 5;
  return novelSeed >>> 0;
};
const novelWord = () => {
  const n = 3 + (xorshift() % 7);
  let w = '';
  for (let k = 0; k < n; k++) w += String.fromCharCode(97 + (xorshift() % 26));
  return w;
};

function uniquePass(n: number, novel = false): number {
  const paras = Array.from({ length: n }, (_, i) => {
    seed = i * 31 + 7;
    return novel ? Array.from({ length: 30 }, novelWord).join(' ') : words(30) + ' u' + (uniqueCounter++);
  });
  const t = performance.now();
  for (const text of paras) {
    const mk = (width: number): TextFrame => ({
      width, wrap: true,
      paragraphs: [{ style: { alignment: 'left', lineHeight: 1.0, spaceBefore: 0, spaceAfter: 0 } as any, children: [{ type: 'text', text, fontFamily: 'PT Sans', fontSize: 14, color: '#000' } as TextRun] }],
    });
    layoutTextFrame(mk(300), { mode: MODE });
    layoutTextFrame(mk(220), { mode: MODE });
  }
  return performance.now() - t;
}

function rewrapPass(n: number): number {
  seed = 4242;
  const text = words(30);
  const mk = (width: number): TextFrame => ({
    width, wrap: true,
    paragraphs: [{ style: { alignment: 'left', lineHeight: 1.0, spaceBefore: 0, spaceAfter: 0 } as any, children: [{ type: 'text', text, fontFamily: 'PT Sans', fontSize: 14, color: '#000' } as TextRun] }],
  });
  layoutTextFrame(mk(300), { mode: MODE });
  const t = performance.now();
  for (let i = 0; i < n; i++) layoutTextFrame(mk(150 + (i % 300)), { mode: MODE });
  return performance.now() - t;
}

function makeTable(t: number, salt: string): TableFrame {
  seed = t * 104729 + 3;
  const rows = 4 + Math.floor(rnd() * 5);
  const cols = 3 + Math.floor(rnd() * 4);
  const out: TableRow[] = [];
  for (let r = 0; r < rows; r++) {
    out.push({
      cells: Array.from({ length: cols }, (_, c) => ({
        content: {
          wrap: true,
          paragraphs: [{
            style: { alignment: c === 0 ? 'left' : 'right', lineHeight: 1.0, spaceBefore: 0, spaceAfter: 0 } as any,
            children: [{ type: 'text', text: salt + (c === 0 || r === 0 ? words(1 + Math.floor(rnd() * 4)) : String(Math.floor(rnd() * 100000) / 100)), fontFamily: 'PT Sans', fontSize: 11, fontWeight: r === 0 ? 'bold' : 'normal', color: '#111' } as TextRun],
          }],
        },
      })),
    });
  }
  return { rows: out, defaultCellStyle: { paddings: 4, borderWidths: 1, borderColors: '#ccc' } };
}

function tablesPass(salt: string): number {
  const tables = Array.from({ length: TABLES }, (_, i) => makeTable(i, salt));
  const t = performance.now();
  for (const tb of tables) {
    layoutTableFrame(tb, { mode: MODE });
    layoutTableFrame({ ...tb, width: 500 }, { mode: MODE });
    layoutTableFrame({ ...tb, width: 380 }, { mode: MODE });
  }
  return performance.now() - t;
}

/** Same tables with explicit column widths (a PPTX grid), laid out 3× at different widths. */
function fixedTablesPass(salt: string): number {
  const tables = Array.from({ length: TABLES }, (_, i) => {
    const tb = makeTable(i, salt);
    return { ...tb, columnWidths: tb.rows[0].cells.map((_, c) => (c === 0 ? 140 : 70)) };
  });
  const t = performance.now();
  for (const tb of tables) {
    layoutTableFrame(tb, { mode: MODE });
    layoutTableFrame({ ...tb, width: 500 }, { mode: MODE });
    layoutTableFrame({ ...tb, width: 380 }, { mode: MODE });
  }
  return performance.now() - t;
}

const minOf = (f: (i: number) => number, n = PASSES) => {
  let m = Infinity;
  for (let i = 0; i < n; i++) m = Math.min(m, f(i));
  return m;
};

const only = process.env.CONSUMER_ONLY;
const want = (k: string) => !only || only.split(',').includes(k);

console.log(`\nvyaz consumer pattern  (mode ${MODE}, PT Sans)\n`);
if (want('deck')) {
  deckPass('jit_');
  const cold = minOf((i) => deckPass(`c${i}_`));
  const warm = minOf(() => deckPass('warm_'));
  const calls = FRAMES * 18;
  console.log(`  deck cold   ${cold.toFixed(1)}ms  (${FRAMES} frames × 18 = ${calls} calls, ${((cold * 1000) / calls).toFixed(1)}µs/call)`);
  console.log(`  deck warm   ${warm.toFixed(1)}ms  (${((warm * 1000) / calls).toFixed(1)}µs/call)`);
} else if (want('deckwarm')) {
  // warm only (for profiling the per-call overhead with every cache hot)
  const warm = minOf(() => deckPass('warm_'));
  console.log(`  deck warm   ${warm.toFixed(1)}ms  (${((warm * 1000) / (FRAMES * 18)).toFixed(1)}µs/call)`);
}
if (want('shapes')) {
  // fontkit layout() calls per deck pass — machine-independent: how much
  // shaping the caches leave (cold = new text, warm = a repeated pass)
  const proto = Object.getPrototypeOf(fontMetricsProvider.getFont('PT Sans', 'normal', 'normal')!._raw);
  const orig = proto.layout;
  let n = 0;
  proto.layout = function (this: unknown, ...a: unknown[]) { n++; return orig.apply(this, a); };
  deckPass('shp_');
  const cold = n;
  n = 0;
  deckPass('shp_');
  console.log(`  deck shapes ${cold} cold / ${n} warm  (fontkit layout() calls per pass)`);
  proto.layout = orig;
}
if (want('unique')) {
  uniquePass(1500);
  const u = minOf(() => uniquePass(500));
  console.log(`  unique      ${((u * 1000) / 500).toFixed(1)}µs/paragraph (prepare + 2 widths)`);
}
if (want('novel')) {
  // every word new to the process: prepare + 2 widths, shaping included
  uniquePass(300, true);
  const u = minOf(() => uniquePass(300, true));
  console.log(`  novel       ${((u * 1000) / 300).toFixed(1)}µs/paragraph (never-seen words, prepare + 2 widths)`);
}
if (want('rewrap')) {
  rewrapPass(30000);
  const r = minOf(() => rewrapPass(5000));
  console.log(`  rewrap      ${((r * 1000) / 5000).toFixed(2)}µs/layout`);
}
if (want('tables')) {
  tablesPass('jit_');
  const cold = minOf((i) => tablesPass(`c${i}_`));
  const warm = minOf(() => tablesPass('warm_'));
  console.log(`  tables cold ${cold.toFixed(1)}ms  (${TABLES} tables × 3 layouts)`);
  console.log(`  tables warm ${warm.toFixed(1)}ms`);
}
if (want('fixedtables')) {
  fixedTablesPass('jit_');
  const cold = minOf((i) => fixedTablesPass(`c${i}_`));
  const warm = minOf(() => fixedTablesPass('warm_'));
  console.log(`  fixed cold  ${cold.toFixed(1)}ms  (same tables, explicit columnWidths)`);
  console.log(`  fixed warm  ${warm.toFixed(1)}ms`);
}
console.log('');
