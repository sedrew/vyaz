/**
 * overflow-wrap-option.test.ts — `LayoutOptions.overflowWrap: 'break-word'`
 * reaches the SVG: a word wider than the frame is painted on several lines.
 */
import { test, expect, beforeAll } from 'bun:test';
import { layoutTextFrame } from '@vyaz/core';
import type { TextFrame } from '@vyaz/core';
import { renderToSVG } from '../src/index.ts';
import { registerUnifont } from './helpers.ts';

beforeAll(async () => {
  await registerUnifont();
});

const frame: TextFrame = {
  width: 60,
  paragraphs: [{
    style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 },
    children: [{ type: 'text', text: 'Supercalifragilistic', fontFamily: 'Unifont', fontSize: 16 } as any],
  }],
};
const textLines = (svg: string) => [...svg.matchAll(/>([^<>]+)</g)].map((m) => m[1].trim()).filter(Boolean);

test("office + overflowWrap 'break-word': the long word is split across lines", () => {
  for (const preset of ['flat', 'glyph'] as const) {
    const before = textLines(renderToSVG(layoutTextFrame(frame, { mode: 'office', glyphAdvances: true }), { preset }));
    const after = textLines(renderToSVG(layoutTextFrame(frame, { mode: 'office', glyphAdvances: true, overflowWrap: 'break-word' }), { preset }));
    expect(before).toEqual(['Supercalifragilistic']);
    expect(after.length).toBeGreaterThan(1);
    expect(after.join('')).toBe('Supercalifragilistic');
  }
});
