/**
 * office-units.test.ts — `LayoutOptions.units`.
 *
 * The `mode: 'office'` defaults are PowerPoint constants in points: 1/8 pt
 * glyph grid, kerning from 12 pt, 1 pt text-box padding. `units: 'px'` turns
 * them into CSS px (1/6 px, 16 px, 4/3 px); `'pt'` (default) keeps the old
 * behaviour. Explicit option values are never converted.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, registerFixtureFonts, registerArialVariants, REAL_ARIAL } from './helpers.ts';
import { layoutTextFrame, layoutTableFrame } from '@vyaz/core';
import type { LayoutOptions, TextFrameLayoutResult } from '@vyaz/core';
import type { TextFrame } from '../src/types/Document.js';

beforeAll(async () => {
  await registerUnifont(); // other files rely on Unifont being the first registered family
  await registerFixtureFonts();
  await registerArialVariants();
});

const TEXT = 'Two Yellow Pears Fly Away Toward Warm Valleys';
const frame = (fontFamily: string, fontSize: number, width?: number): TextFrame => ({
  width,
  wrap: true,
  paragraphs: [{
    style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 },
    children: [{ type: 'text', text: TEXT, fontFamily, fontSize } as any],
  }],
});
const sig = (r: TextFrameLayoutResult) => ({ textBox: r.textBox, content: r.content, lines: r.lines.map((l) => [l.width, l.spans.map((s) => s.width)]) });
const PX_DEFAULTS: LayoutOptions = { advanceQuantum: 1 / 6, kernMinSize: 16, textBoxPadding: 4 / 3 };
const PT_DEFAULTS: LayoutOptions = { advanceQuantum: 0.125, kernMinSize: 12, textBoxPadding: 1 };

describe('units', () => {
  for (const size of [11, 13, 16, 21.33]) {
    test(`office, ${size}: 'px' = the office defaults converted to px`, () => {
      const px = layoutTextFrame(frame('Roboto', size, 250), { mode: 'office', units: 'px' });
      const explicit = layoutTextFrame(frame('Roboto', size, 250), { mode: 'office', ...PX_DEFAULTS });
      expect(sig(px)).toEqual(sig(explicit));
    });
    test(`office, ${size}: default and 'pt' = the pt defaults (unchanged)`, () => {
      const dflt = layoutTextFrame(frame('Roboto', size, 250), { mode: 'office' });
      const pt = layoutTextFrame(frame('Roboto', size, 250), { mode: 'office', units: 'pt' });
      const explicit = layoutTextFrame(frame('Roboto', size, 250), { mode: 'office', ...PT_DEFAULTS });
      expect(sig(pt)).toEqual(sig(dflt));
      expect(sig(dflt)).toEqual(sig(explicit));
    });
  }

  test("'px' changes the grid and the padding", () => {
    const px = layoutTextFrame(frame('Roboto', 13), { mode: 'office', units: 'px' });
    const pt = layoutTextFrame(frame('Roboto', 13), { mode: 'office' });
    expect(sig(px)).not.toEqual(sig(pt));
    // every glyph advance on the 1/6 px grid
    const adv = layoutTextFrame(frame('Roboto', 13), { mode: 'office', units: 'px', glyphAdvances: true }).lines[0].spans[0].glyphAdvances!;
    for (const a of adv) expect(Math.abs(a * 6 - Math.round(a * 6))).toBeLessThan(1e-3);
  });

  test('explicit values are not converted', () => {
    const a = layoutTextFrame(frame('Roboto', 13), { mode: 'office', units: 'px', advanceQuantum: 0.5, textBoxPadding: 2 });
    const b = layoutTextFrame(frame('Roboto', 13), { mode: 'office', units: 'pt', advanceQuantum: 0.5, textBoxPadding: 2 });
    expect(sig(a)).toEqual(sig(b));
  });

  test('browser mode ignores units', () => {
    const a = layoutTextFrame(frame('Roboto', 13), { units: 'px' });
    const b = layoutTextFrame(frame('Roboto', 13));
    expect(sig(a)).toEqual(sig(b));
  });

  test('tables forward units', () => {
    const t = { rows: [{ cells: [{ content: frame('Roboto', 13), style: { paddings: 0 } }] }] };
    const r = layoutTableFrame(t, { mode: 'office', units: 'px' });
    const plain = layoutTextFrame({ ...frame('Roboto', 13), width: undefined, wrap: false }, { mode: 'office', units: 'px' });
    expect(r.rows[0].cells[0].width).toBe(plain.content.width);
  });
});

describe.skipIf(!REAL_ARIAL)("units: 'px' kerning threshold is 16 px (= 12 pt)", () => {
  const w = (size: number, o: LayoutOptions) => layoutTextFrame(frame('Arial', size), { mode: 'office', textBoxPadding: 0, ...o }).textBox.width;
  test('13 px (9.75 pt): kerned in pt units, not in px units', () => {
    expect(w(13, { units: 'pt' })).toBeLessThan(w(13, { units: 'pt', shaping: false }) - 1);
    expect(w(13, { units: 'px' })).toBe(w(13, { units: 'px', shaping: false, advanceQuantum: 1 / 6 }));
  });
  test('16 px: kerned in px units', () => {
    expect(w(16, { units: 'px' })).toBeLessThan(w(16, { units: 'px', shaping: false, advanceQuantum: 1 / 6 }) - 1);
  });
});
