/**
 * default-ignorable.test.ts — bidi controls, ZWJ / ZWNJ, word joiner, variation
 * selectors… are zero-width even when the font has no glyph for them (a
 * browser paints nothing there), not the missing-glyph estimate.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { layoutTextFrame, fontMetricsProvider, measurePx } from '@vyaz/core';
import { registerFixtureFonts } from './helpers.ts';

beforeAll(async () => {
  await registerFixtureFonts();
});

const IGNORABLES = ['\u2066', '\u2067', '\u2068', '\u2069', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', '\u200E', '\u200F', '\u200D', '\u2060', '\uFE0F'];

describe('default-ignorable code points', () => {
  const font = () => fontMetricsProvider.getFont('Roboto', '400', 'normal')!;

  for (const engine of ['advance', 'shape'] as const) {
    test(`measurePx (${engine}): an unmapped control adds nothing`, () => {
      const f = font();
      const w = (t: string) => measurePx(f._raw, 16 / f.unitsPerEm, 16, t, { engine });
      const plain = w('ab');
      for (const c of IGNORABLES) expect(w(`a${c}b`)).toBeCloseTo(plain, 6);
      expect(w('a\u2068b\u2069')).toBeCloseTo(plain, 6);
      // a real missing glyph still gets the estimate
      expect(w('a\u2610b')).toBeGreaterThan(plain + 1);
    });
  }

  test('layout: an isolate around a word keeps the line width', () => {
    const frame = (t: string) => ({
      wrap: false,
      paragraphs: [{
        style: { alignment: 'left' as const, lineHeight: 1, spaceBefore: 0, spaceAfter: 0 },
        children: [{ type: 'text' as const, text: t, fontFamily: 'Roboto', fontSize: 16, fontWeight: 'normal' as const, fontStyle: 'normal' as const, color: '#000' }],
      }],
    });
    const w = (t: string) => layoutTextFrame(frame(t)).content.width;
    expect(w('one \u2067two\u2069 three')).toBeCloseTo(w('one two three'), 6);
    expect(w('\u202Eabc\u202C')).toBeCloseTo(w('abc'), 6);
  });
});
