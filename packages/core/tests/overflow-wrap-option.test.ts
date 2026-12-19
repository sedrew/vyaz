/**
 * overflow-wrap-option.test.ts — `LayoutOptions.overflowWrap`, the default
 * `overflow-wrap` for paragraphs that leave their own unset.
 *
 * The PowerPoint block pins office-mode line breaks with `'break-word'` to
 * what PowerPoint for Mac produced for the same text, font, size and box
 * (Arial, insets 0, line contents read through PowerPoint's object model):
 * PowerPoint breaks a word wider than the box at the last grapheme that fits,
 * after the ordinary break opportunities are used up — CSS `break-word`.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, registerArialVariants, REAL_ARIAL } from './helpers.ts';
import { layoutTextFrame, layoutTableFrame } from '@vyaz/core';
import type { LayoutOptions } from '@vyaz/core';
import type { Paragraph, TextFrame, OverflowWrap } from '../src/types/Document.js';

beforeAll(async () => {
  await registerUnifont();
  await registerArialVariants();
});

const para = (text: string, fontFamily: string, fontSize: number, overflowWrap?: OverflowWrap): Paragraph => ({
  style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0, ...(overflowWrap ? { overflowWrap } : {}) },
  children: [{ type: 'text', text, fontFamily, fontSize } as any],
});
const frame = (p: Paragraph, width: number): TextFrame => ({ width, paragraphs: [p] });
const lines = (f: TextFrame, o: LayoutOptions = {}) => layoutTextFrame(f, o).lines.map((l) => l.spans.map((s) => s.text).join(''));

describe('LayoutOptions.overflowWrap', () => {
  const long = (ow?: OverflowWrap) => frame(para('Supercalifragilistic', 'Unifont', 16, ow), 60);

  test('unset: a long word overflows, as before', () => {
    expect(lines(long())).toEqual(['Supercalifragilistic']);
    expect(lines(long(), { mode: 'office' })).toEqual(['Supercalifragilistic']);
  });

  for (const ow of ['break-word', 'anywhere'] as const) {
    test(`'${ow}': the word breaks at the box edge (every mode)`, () => {
      for (const mode of ['browser', 'office'] as const) {
        const got = lines(long(), { mode, overflowWrap: ow });
        expect(got.length).toBeGreaterThan(1);
        expect(got.join('')).toBe('Supercalifragilistic');
      }
    });
  }

  test("a paragraph's own overflowWrap wins", () => {
    expect(lines(long('normal'), { overflowWrap: 'break-word' })).toEqual(['Supercalifragilistic']);
  });

  test('tables forward it to cell text', () => {
    const t = { rows: [{ cells: [{ content: long(), style: { paddings: 0 } }] }], columnWidths: [60] };
    const cellLines = (o: LayoutOptions) => layoutTableFrame(t, o).rows[0].cells[0].content.lines.length;
    expect(cellLines({})).toBe(1);
    expect(cellLines({ overflowWrap: 'break-word' })).toBeGreaterThan(1);
  });
});

// [text, box width pt, size pt, PowerPoint's lines]
const POWERPOINT: [string, number, number, string[]][] = [
  ['Supercalifragilisticexpialidocious', 100, 18, ['Supercalifra', 'gilisticexpiali', 'docious']],
  ['Hi Supercalifragilisticexpialidocious', 100, 18, ['Hi ', 'Supercalifra', 'gilisticexpiali', 'docious']],
  ['abc defghijklmnopqrstuvwxyz', 60, 18, ['abc ', 'defghij', 'klmnop', 'qrstuv', 'wxyz']],
  ['Antidisestablishmentarianism ok', 90, 18, ['Antidisesta', 'blishmenta', 'rianism ok']],
  ['WWW', 5, 18, ['W', 'W', 'W']],
  ['e-mailaddressverylong', 60, 18, ['e-', 'mailad', 'dressv', 'erylong']],
  ['Pneumonoultramicroscopic, end.', 80, 18, ['Pneumon', 'oultramicr', 'oscopic, ', 'end.']],
  ['12345678901234567890', 50, 12, ['1234567', '8901234', '567890']],
];

describe.skipIf(!REAL_ARIAL)("office + overflowWrap: 'break-word' = PowerPoint's line breaks", () => {
  for (const [text, width, size, expected] of POWERPOINT) {
    test(`${text} @ ${width}pt`, () => {
      expect(lines(frame(para(text, 'Arial', size), width), { mode: 'office', overflowWrap: 'break-word' })).toEqual(expected);
    });
  }
});
