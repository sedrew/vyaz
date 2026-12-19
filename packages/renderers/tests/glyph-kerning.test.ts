/**
 * glyph-kerning.test.ts — the `glyph` preset paints kerned text at its
 * measured width: per-glyph x positions follow `Span.glyphAdvances`, which
 * now carry the kerning the span width was measured with.
 */
import { test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontMetricsProvider, layoutTextFrame } from '@vyaz/core';
import type { TextFrame } from '@vyaz/core';
import { renderToSVG } from '../src/index.ts';
import { registerUnifont } from './helpers.ts';

beforeAll(async () => {
  await registerUnifont(); // first: font-fallback.test.ts substitutes the first registered font
  const roboto = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../core/tests/fixtures/Roboto-VariableFont_wdth,wght.ttf'));
  await fontMetricsProvider.registerFont('Roboto', { weight: 'normal' }, roboto);
});

const frame: TextFrame = {
  paragraphs: [{
    style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 },
    children: [{ type: 'text', text: 'AVATAR WAVE', fontFamily: 'Roboto', fontSize: 40 } as any],
  }],
};

test('glyph preset: the last glyph starts where the kerned measurement puts it', () => {
  const layout = layoutTextFrame(frame, { shaping: true, glyphAdvances: true });
  const span = layout.lines[0].spans.find((s) => s.text.length > 0)!;
  const svg = renderToSVG(layout, { preset: 'glyph' });
  const xs = (/<tspan[^>]* x="([^"]+)"/.exec(svg)?.[1] ?? '').split(' ').map(Number);
  const lastAdvance = span.glyphAdvances![span.text.length - 1];
  // last x + last advance = the span's measured (kerned) width
  expect(Math.abs(xs[xs.length - 1] + lastAdvance - (span.x + span.width))).toBeLessThan(0.1);
});
