/**
 * glyph-advances-kerning.test.ts — with shaping on (`shaping: true`, or the
 * `mode: 'office'` default for kern-table fonts from 12 pt), `Span.glyphAdvances`
 * carry the kerning and ligatures the span width was measured with, so they
 * sum to `span.width`. They used to be the plain per-code-point advances, and
 * the SVG `glyph` preset painted kerned text wider than its measured width.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, registerFixtureFonts, registerArialVariants, REAL_ARIAL } from './helpers.ts';
import { layoutTextFrame } from '@vyaz/core';
import type { LayoutOptions } from '@vyaz/core';

beforeAll(async () => {
  await registerUnifont();
  await registerFixtureFonts();
  await registerArialVariants();
});

const TEXT = 'AVATAR WAVE: Toyota Yearly office fifty';
const spans = (fontFamily: string, fontSize: number, o: LayoutOptions) =>
  layoutTextFrame(
    { paragraphs: [{ style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 }, children: [{ type: 'text', text: TEXT, fontFamily, fontSize } as any] }] } as any,
    { ...o, glyphAdvances: true },
  ).lines.flatMap((l) => l.spans).filter((s) => s.type === 'text' && s.glyphAdvances && s.text.length > 0);
const sum = (a: ArrayLike<number>) => { let t = 0; for (let i = 0; i < a.length; i++) t += a[i]; return t; };

function expectSumsToWidth(fontFamily: string, fontSize: number, o: LayoutOptions) {
  const ss = spans(fontFamily, fontSize, o);
  expect(ss.length).toBeGreaterThan(0);
  for (const s of ss) {
    expect(s.glyphAdvances!.length).toBe(s.text.length);
    expect(Math.abs(sum(s.glyphAdvances!) - s.width)).toBeLessThan(0.02);
  }
}

describe('glyphAdvances follow the shaped (kerned) width', () => {
  for (const size of [11, 20, 36]) {
    test(`Roboto ${size}, shaping: true (GPOS kerning)`, () => expectSumsToWidth('Roboto', size, { shaping: true }));
    test(`Roboto ${size}, shaping: true + 1/8 grid`, () => expectSumsToWidth('Roboto', size, { shaping: true, advanceQuantum: 0.125 }));
    test(`Roboto ${size}, office (never kerned)`, () => expectSumsToWidth('Roboto', size, { mode: 'office' }));
    test(`Roboto ${size}, browser default (advance sum, unchanged)`, () => expectSumsToWidth('Roboto', size, {}));
  }

  test('kerning really changes the advances (the test above is sensitive)', () => {
    const kerned = spans('Roboto', 20, { shaping: true })[0];
    const plain = spans('Roboto', 20, {})[0];
    expect(kerned.width).toBeLessThan(plain.width - 1);
    expect(Array.from(kerned.glyphAdvances!)).not.toEqual(Array.from(plain.glyphAdvances!));
  });
});

describe.skipIf(!REAL_ARIAL)('office mode, Arial (kern table)', () => {
  for (const size of [9, 12, 20]) {
    test(`${size} pt`, () => expectSumsToWidth('Arial', size, { mode: 'office' }));
  }
});
