/**
 * shape-tables.test.ts — the precompiled `shape`-profile shortcut
 * (src/measure/ShapeTables.ts) must reproduce fontkit `layout()` widths bit for bit.
 *
 * Differential: random strings over Latin / Cyrillic / Greek / punctuation —
 * plus characters that must force the fontkit path (ligature starters, marks,
 * soft hyphen, astral, fraction slash) — measured with the shortcut on, then
 * with it off (pure fontkit), on every fixture font, kerned and unkerned, with
 * and without the office 1/8 pt grid, static and variation instances.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createFontFace, type FontFace } from '../src/measure/FontEngine.js';
import { measurePx, clearMeasureCache, type MeasureProfile } from '../src/measure/FontkitMeasureContext.js';
import { setShapeTablesEnabled, shapedWidthFast, shapeScriptTagOf } from '../src/measure/ShapeTables.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = resolve(HERE, 'fixtures');
const BENCH_FIX = resolve(HERE, '../../../bench/fixtures');

const fonts: Array<[string, FontFace]> = [];

beforeAll(async () => {
  const load = async (name: string, path: string, variation?: Record<string, number>) =>
    fonts.push([name, await createFontFace(readFileSync(path), variation ? { variation } : undefined)]);
  await load('PT Sans', `${BENCH_FIX}/PT_Sans-Web-Regular.ttf`);
  await load('PT Sans Bold', `${BENCH_FIX}/PT_Sans-Web-Bold.ttf`);
  await load('PT Sans Italic', `${BENCH_FIX}/PT_Sans-Web-Italic.ttf`);
  await load('GreatVibes', `${FIX}/GreatVibes-Regular.ttf`);
  await load('Roboto VF', `${FIX}/Roboto-VariableFont_wdth,wght.ttf`);
  await load('Roboto VF wght 650', `${FIX}/Roboto-VariableFont_wdth,wght.ttf`, { wght: 650 });
  await load('Inter VF', `${FIX}/Inter-Variable.ttf`);
  await load('Inter VF wght 300', `${FIX}/Inter-Variable.ttf`, { wght: 300 });
  await load('Unifont', `${FIX}/unifont-17.0.05.otf`);
});

const EASY =
  'AVTWYoaecLTPrvyw.,;:!?-–—"\'«»()[]{}/&@#%1234567890     ' +
  'ÀÉÎõüçñßÆøåĳœŁłŚźŻĞş×÷ªº' +
  'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюяЇїЄєҐґ' +
  'ΑΒΓΔΛΣΩαβγδλμπσω' +
  '№™€£¥…‰•·‘’“”„‹›  ';
/** Characters that must leave the run to fontkit (ligatures, marks, ignorables, astral, frac). */
const HARD = ['fi', 'ffl', 'fl', 'Th', '́', '­', 'ﬁ', '\u{1F600}', '⁄', '½', '​', 'ά', ';'];

let seed = 42;
const rnd = (n: number) => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed % n;
};
const easy = [...EASY];
/** Mostly shortcut-eligible text; `hard` sprinkles in characters that must take the fontkit path. */
function randomText(hard: boolean): string {
  const len = 1 + rnd(40);
  let s = '';
  for (let i = 0; i < len; i++) s += hard && rnd(30) === 0 ? HARD[rnd(HARD.length)] : easy[rnd(easy.length)];
  return s;
}

const PROFILES: Array<[string, MeasureProfile]> = [
  ['shape', { engine: 'shape' }],
  ['shape kern:false', { engine: 'shape', features: { kern: false } }],
  ['office', { engine: 'shape', kernMinSize: 12, kernRequiresTable: true, advanceQuantum: 0.125 }],
  ['shape grid 1/6', { engine: 'shape', advanceQuantum: 1 / 6 }],
  ['shape liga:false', { engine: 'shape', features: { liga: false } }],
];

describe('ShapeTables shortcut = fontkit layout()', () => {
  test('script classes match fontkit script detection', () => {
    const raw: any = fonts[0][1]._raw;
    let checked = 0;
    for (let cp = 0; cp <= 0xffff; cp++) {
      const tag = shapeScriptTagOf(cp);
      if (tag === null) continue;
      expect([cp, raw.layout(String.fromCharCode(cp)).script]).toEqual([cp, tag]);
      checked++;
    }
    expect(checked).toBeGreaterThan(900);
  });

  test('widths are bit-identical on every fixture font and profile', () => {
    const texts = Array.from({ length: 600 }, (_, i) => randomText(i % 2 === 1));
    let fast = 0;
    let total = 0;
    for (const [, face] of fonts) {
      const raw = face._raw;
      for (const [, prof] of PROFILES) {
        for (const size of [11, 13]) {
          const scale = size / face.unitsPerEm;
          setShapeTablesEnabled(true);
          clearMeasureCache();
          const on = texts.map((t) => measurePx(raw, scale, size, t, prof));
          setShapeTablesEnabled(false);
          clearMeasureCache();
          const off = texts.map((t) => measurePx(raw, scale, size, t, prof));
          setShapeTablesEnabled(true);
          for (let i = 0; i < texts.length; i++) {
            if (!Object.is(on[i], off[i])) {
              throw new Error(`${face._raw.fullName} ${JSON.stringify(prof)} ${size}px ${JSON.stringify(texts[i])}: ${on[i]} vs fontkit ${off[i]}`);
            }
          }
          for (const t of texts) {
            total++;
            if (!Number.isNaN(shapedWidthFast(raw, scale, prof.advanceQuantum ?? 0, t, `t${JSON.stringify(prof.features ?? {})}`, prof.features, false))) fast++;
          }
        }
      }
    }
    // the shortcut must actually carry most of this (mostly easy) text
    expect(fast / total).toBeGreaterThan(0.2);
  }, 60_000);

  test('kerned pairs come out of the shortcut, not the fallback', () => {
    const face = fonts[0][1]; // PT Sans: GPOS kern
    const scale = 24 / face.unitsPerEm;
    const w = shapedWidthFast(face._raw, scale, 0, 'AVATAR To', 'k', undefined, false);
    expect(Number.isNaN(w)).toBe(false);
    setShapeTablesEnabled(false);
    clearMeasureCache();
    const ref = measurePx(face._raw, scale, 24, 'AVATAR To', { engine: 'shape' });
    setShapeTablesEnabled(true);
    expect(w).toBe(ref);
    // and it is kerned
    expect(w).toBeLessThan(measurePx(face._raw, scale, 24, 'AVATAR To', { engine: 'advance' }));
  });
});
