/**
 * end-run-style.test.ts — `Paragraph.endRunStyle` moves the text that
 * follows an empty paragraph: the second line's baseline in the SVG.
 */
import { test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontMetricsProvider, layoutTextFrame } from '@vyaz/core';
import type { TextFrame, Paragraph } from '@vyaz/core';
import { renderToSVG } from '../src/index.ts';
import { registerUnifont } from './helpers.ts';

beforeAll(async () => {
  await registerUnifont(); // first: font-fallback.test.ts substitutes the first registered font
  const roboto = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../core/tests/fixtures/Roboto-VariableFont_wdth,wght.ttf'));
  await fontMetricsProvider.registerFont('Roboto', { weight: 'normal' }, roboto);
});

const style = { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 } as const;
const p = (text: string): Paragraph => ({ style: { ...style }, children: [{ type: 'text', text, fontFamily: 'Roboto', fontSize: 30 } as any] });
const frame = (end?: Paragraph['endRunStyle']): TextFrame => ({
  width: 300,
  paragraphs: [p('Top'), { style: { ...style }, children: [], ...(end ? { endRunStyle: end } : {}) }, p('Bottom')],
});
const bottomY = (f: TextFrame) => {
  const svg = renderToSVG(layoutTextFrame(f, { mode: 'office' }), { preset: 'flat' });
  return Number(/<text[^>]* y="([\d.]+)"[^>]*>\s*<tspan[^>]*>Bottom/.exec(svg)?.[1] ?? /y="([\d.]+)"[^>]*>Bottom/.exec(svg)?.[1]);
};

test('the empty paragraph is 1.2 × 30 tall, not 1.2 × 12', () => {
  expect(bottomY(frame({ fontSize: 30 })) - bottomY(frame())).toBeCloseTo(1.2 * (30 - 12), 1);
});
