/**
 * font-family-quotes.test.ts — a family registered as `Odd 'Name'` renders
 * its text in every preset. Core used to lose the trailing quote when parsing
 * the font token, so the run had no span and nothing reached the SVG.
 * (The renderer still strips quotes from the emitted `font-family` — see
 * `safeFamily` — the layout, widths and glyph positions use the exact face.)
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontMetricsProvider, layoutTextFrame } from '@vyaz/core';
import type { TextFrame } from '@vyaz/core';
import { renderToSVG } from '../src/index.ts';
import { registerUnifont } from './helpers.ts';

const ODD = "Odd 'Name'";

beforeAll(async () => {
  await registerUnifont(); // first: font-fallback.test.ts substitutes the first registered font
  const roboto = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../core/tests/fixtures/Roboto-VariableFont_wdth,wght.ttf'));
  await fontMetricsProvider.registerFont(ODD, { weight: 'normal' }, roboto);
});

const frame: TextFrame = {
  width: 300,
  wrap: true,
  paragraphs: [{
    style: { alignment: 'left', lineHeight: 1.2, spaceBefore: 0, spaceAfter: 0 },
    children: [{ type: 'text', text: 'Quoted face', fontFamily: ODD, fontSize: 16 } as any],
  }],
};

describe("renderToSVG — family name with a quote", () => {
  for (const preset of ['flat', 'browser', 'preserve', 'glyph'] as const) {
    test(preset, () => {
      const layout = layoutTextFrame(frame, { glyphAdvances: preset === 'glyph' });
      const svg = renderToSVG(layout, { preset });
      expect(svg).toContain('Quoted');
      expect(svg).toContain('face');
    });
  }
});
