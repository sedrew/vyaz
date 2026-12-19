/**
 * office-units.test.ts — `units: 'px'` reaches the SVG: the glyph preset
 * places glyphs on the 1/6 px (= 1/8 pt) grid instead of 1/8 px.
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
    children: [{ type: 'text', text: 'Grid', fontFamily: 'Roboto', fontSize: 13 } as any],
  }],
};
const xs = (opts: Record<string, unknown>) => {
  const svg = renderToSVG(layoutTextFrame(frame, { mode: 'office', glyphAdvances: true, ...opts }), { preset: 'glyph' });
  return (svg.match(/<tspan[^>]* x="([^"]+)"/) ?? [])[1];
};

test("glyph x positions follow the px office defaults with units 'px'", () => {
  expect(xs({ units: 'px' })).toBe(xs({ advanceQuantum: 1 / 6, kernMinSize: 16 }));
  expect(xs({ units: 'pt' })).toBe(xs({}));
  expect(xs({ units: 'px' })).not.toBe(xs({ units: 'pt' }));
});
