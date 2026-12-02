/**
 * consumer.ts — mirrors a pptx-export consumer: many small text boxes, each
 * laid out ~18× at varying widths (the consumer's layout loop measures every
 * block repeatedly while fitting), plus the "unique paragraph" path
 * (prepare + 2 widths) that a parley prototype was compared against.
 *
 *   bun run bench/consumer.ts
 *   CONSUMER_FRAMES=900 CONSUMER_REPS=18 CONSUMER_MODE=office bun run bench/consumer.ts
 *
 * PT Sans (kern table + GPOS + GSUB) from bench/fixtures. Synthetic text only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fontMetricsProvider } from '../packages/core/src/measure/FontMetricsProvider.js';
import { layoutTextFrame } from '../packages/core/src/layout/TextFrameLayoutEngine.js';
import type { TextFrame, Paragraph, TextRun } from '../packages/core/src/types/Document.js';

const FIX = resolve(import.meta.dir, 'fixtures');
for (const [file, weight, style] of [
  ['PT_Sans-Web-Regular.ttf', 'normal', 'normal'],
  ['PT_Sans-Web-Bold.ttf', 'bold', 'normal'],
  ['PT_Sans-Web-Italic.ttf', 'normal', 'italic'],
] as const) {
  await fontMetricsProvider.registerFont('PT Sans', { weight, style }, readFileSync(`${FIX}/${file}`));
}

const WORDS = ('lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore ' +
  'magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat ' +
  'Duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur Excepteur sint occaecat cupidatat ' +
  'non proident sunt culpa qui officia deserunt mollit anim id est laborum Revenue Q3 2024 growth 12.5% AVAToday').split(' ');

const FRAMES = Number(process.env.CONSUMER_FRAMES ?? 900);
const REPS = Number(process.env.CONSUMER_REPS ?? 18);
const MODES = (process.env.CONSUMER_MODE ?? 'office,browser').split(',') as ('office' | 'browser')[];
const ITERS = Number(process.env.CONSUMER_ITERS ?? 5);

let seed = 1;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = () => WORDS[Math.floor(rnd() * WORDS.length)];
const words = (n: number) => Array.from({ length: n }, pick).join(' ');

function makeFrame(salt: string): TextFrame {
  const nPara = 2 + Math.floor(rnd() * 4);
  const paragraphs: Paragraph[] = [];
  const size = [10, 12, 14, 18, 24][Math.floor(rnd() * 5)];
  for (let p = 0; p < nPara; p++) {
    const children: TextRun[] = [];
    const nRuns = 1 + Math.floor(rnd() * 2);
    for (let r = 0; r < nRuns; r++) {
      children.push({
        type: 'text',
        text: (p === 0 && r === 0 ? salt : '') + words(3 + Math.floor(rnd() * 10)) + (r + 1 < nRuns ? ' ' : ''),
        fontFamily: 'PT Sans',
        fontSize: p === 0 ? size + 4 : size,
        fontWeight: r === 1 ? 'bold' : 'normal',
        color: '#000',
      } as TextRun);
    }
    paragraphs.push({ style: { alignment: p === 0 ? 'center' : 'left', lineHeight: 1.1, spaceBefore: 0, spaceAfter: 4, whiteSpace: 'normal' }, children });
  }
  return { width: 300, wrap: true, paragraphs };
}

function frames(salt: string): TextFrame[] {
  seed = 1;
  return Array.from({ length: FRAMES }, () => makeFrame(salt));
}
const widthAt = (i: number) => 120 + ((i * 37) % 400);

/** Each frame laid out REPS× at varying widths (same paragraph objects: the prepare-cache may hit). */
function deck(fs: TextFrame[], mode: 'office' | 'browser'): number {
  const t = performance.now();
  for (const fr of fs) for (let k = 0; k < REPS; k++) layoutTextFrame({ ...fr, width: widthAt(k) }, { mode });
  return performance.now() - t;
}

const PARA_WORDS = 30;
/** µs per unique ~30-word paragraph: prepare + layout at 2 widths. */
function uniquePara(mode: 'office' | 'browser', n: number, salt: string): number {
  seed = 7;
  const fs: TextFrame[] = Array.from({ length: n }, (_, i) => ({
    width: 400,
    wrap: true,
    paragraphs: [{
      style: { alignment: 'left', lineHeight: 1.2, spaceBefore: 0, spaceAfter: 0, whiteSpace: 'normal' },
      children: [{ type: 'text', text: `${salt}${i} ${words(PARA_WORDS)}`, fontFamily: 'PT Sans', fontSize: 14, color: '#000' } as TextRun],
    }],
  }));
  const t = performance.now();
  for (const fr of fs) {
    layoutTextFrame(fr, { mode });
    layoutTextFrame({ ...fr, width: 250 }, { mode });
  }
  return ((performance.now() - t) * 1000) / n;
}

const min = (xs: number[]) => Math.min(...xs);
console.log(`\nconsumer bench  (${FRAMES} frames × ${REPS} widths, PT Sans, min of ${ITERS})\n`);
for (const mode of MODES) {
  const fsWarm = frames('w_');
  deck(fsWarm, mode); // JIT + caches
  const warm = min(Array.from({ length: ITERS }, () => deck(fsWarm, mode)));
  const cold = min(Array.from({ length: ITERS }, (_, i) => deck(frames(`c${mode}${i}_${Date.now()}_`), mode)));
  uniquePara(mode, 200, 'jit');
  const uniq = min(Array.from({ length: ITERS }, (_, i) => uniquePara(mode, 500, `u${i}x${Date.now()}`)));
  const calls = FRAMES * REPS;
  console.log(
    `  ${mode.padEnd(7)} deck warm ${warm.toFixed(1).padStart(7)}ms (${((warm * 1000) / calls).toFixed(2)}µs/call)   ` +
      `deck fresh-text ${cold.toFixed(1).padStart(7)}ms   unique-para prepare+2w ${uniq.toFixed(1)}µs`,
  );
}
console.log();
