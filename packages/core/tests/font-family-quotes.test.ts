/**
 * font-family-quotes.test.ts — a family name holding a quote (`Odd 'Name'`)
 * is matched as written: the CSS font token quotes it, the measure context
 * reads it back unchanged. It used to lose its trailing quote and lay out no
 * span at all.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutTextFrame, fontMetricsProvider, makeFontToken } from '@vyaz/core';
import type { TextFrame } from '../src/types/Document.js';
import { registerUnifont } from './helpers.ts';

const ODD = "Odd 'Name'";
const DQ = 'Dq "Face" \\ Sans';

beforeAll(async () => {
  await registerUnifont();
  const roboto = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'Roboto-VariableFont_wdth,wght.ttf'));
  await fontMetricsProvider.registerFont(ODD, { weight: 'normal', style: 'normal' }, roboto);
  await fontMetricsProvider.registerFont(DQ, { weight: 'normal', style: 'normal' }, roboto);
  await fontMetricsProvider.registerFont('Plain Roboto Q', { weight: 'normal', style: 'normal' }, roboto);
});

const frame = (fontFamily: string | string[]): TextFrame => ({
  width: 400,
  paragraphs: [{
    style: { alignment: 'left', lineHeight: 1.2, spaceBefore: 0, spaceAfter: 0 },
    children: [{ text: 'Hello world', fontFamily, fontSize: 16 }],
  }],
}) as TextFrame;

describe('font family with a quote in its name', () => {
  for (const name of [ODD, DQ]) {
    test(`${name}: laid out with the registered face, same as a plain name`, () => {
      const plain = layoutTextFrame(frame('Plain Roboto Q'));
      for (const onMissingFont of ['throw', 'substitute'] as const) {
        const r = layoutTextFrame(frame(name), { onMissingFont });
        const spans = r.lines.flatMap((l) => l.spans);
        expect(spans.length).toBeGreaterThan(0);
        expect(spans.map((s) => s.text).join('')).toBe('Hello world');
        expect(spans[0].style.fontFamily).toBe(name);
        expect(r.warnings).toBeUndefined();
        expect(r.content.width).toBe(plain.content.width);
      }
    });
  }

  test('a fallback list reaches the quoted family', () => {
    const r = layoutTextFrame(frame(['No Such Face', ODD]));
    expect(r.lines[0].spans[0].style.fontFamily).toBe(ODD);
    expect(r.lines[0].spans.map((s) => s.text).join('')).toBe('Hello world');
  });

  test('font token: quoted only when the name needs it', () => {
    expect(makeFontToken({ text: 'x', fontFamily: 'Roboto' } as any, 16)).toBe('normal 400 16px Roboto');
    expect(makeFontToken({ text: 'x', fontFamily: ODD } as any, 16)).toBe(`normal 400 16px "Odd 'Name'"`);
    expect(makeFontToken({ text: 'x', fontFamily: ['A B', ODD] } as any, 16)).toBe(`normal 400 16px A B,"Odd 'Name'"`);
  });
});
