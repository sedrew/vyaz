/**
 * table-text-options.test.ts — `layoutTableFrame` forwards the text layout
 * options (`advanceQuantum`, `kernMinSize`, `shaping`, `glyphAdvances`,
 * `textBoxPadding`, `markMissingGlyphs`) to every cell: content, the
 * natural-width pass, `before` / `after` and nested tables. It used to pass
 * only `mode` / `onMissingFont`, so a cell measured differently from the same
 * text in a plain text frame.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, registerFixtureFonts, makeParagraph, makeTextFrame } from './helpers.ts';
import { layoutTableFrame, layoutTextFrame } from '@vyaz/core';
import type { LayoutOptions, TextFrameLayoutResult } from '@vyaz/core';
import type { TableFrame, TableCell } from '../src/types/TableTypes.js';
import type { TextFrame } from '../src/types/Document.js';

beforeAll(async () => {
  await registerUnifont();
  await registerFixtureFonts();
});

const TEXT = 'AVATAR To Wa: Yearly WAVE totals, AT&T vs. LTV.';
const tf = (fontSize: number): TextFrame =>
  makeTextFrame([makeParagraph(TEXT, { fontFamily: 'Roboto', fontSize })]);

/** Everything that would show a measuring difference. */
const shape = (r: TextFrameLayoutResult) => ({
  content: r.content,
  textBox: r.textBox,
  lines: r.lines.map((l) => ({
    x: l.x, width: l.width,
    spans: l.spans.map((s) => ({ text: s.text, x: s.x, width: s.width, glyphAdvances: s.glyphAdvances ? Array.from(s.glyphAdvances) : undefined })),
  })),
});

const OPTION_SETS: [string, LayoutOptions][] = [
  ['advanceQuantum', { advanceQuantum: 0.5 }],
  ['shaping + kernMinSize', { shaping: true, kernMinSize: 30 }],
  ['shaping, kern every size', { shaping: true }],
  ['glyphAdvances', { glyphAdvances: true }],
  ['textBoxPadding', { textBoxPadding: 3 }],
  ['office + overrides', { mode: 'office', advanceQuantum: 0.25, kernMinSize: 8, textBoxPadding: 0, glyphAdvances: true }],
];

const W = 180;

describe('table cells lay text out with the table options', () => {
  for (const [name, opts] of OPTION_SETS) {
    for (const fontSize of [9, 13, 20]) {
      test(`${name} — ${fontSize}px: cell = plain text frame at the cell width`, () => {
        const cell: TableCell = { content: tf(fontSize), style: { paddings: 0 } };
        const table: TableFrame = { rows: [{ cells: [cell] }], columnWidths: [W] };
        const r = layoutTableFrame(table, opts);
        const plain = layoutTextFrame({ ...tf(fontSize), width: W, wrap: true }, opts);
        expect(shape(r.rows[0].cells[0].content)).toEqual(shape(plain));
      });
    }
  }

  test('the option really changes the layout (the test above is sensitive)', () => {
    const plainDefault = layoutTextFrame({ ...tf(13), width: W, wrap: true });
    const plainQ = layoutTextFrame({ ...tf(13), width: W, wrap: true }, { advanceQuantum: 0.5 });
    expect(shape(plainQ)).not.toEqual(shape(plainDefault));
  });

  test('natural-width pass: column width = unwrapped width with the options', () => {
    const opts: LayoutOptions = { advanceQuantum: 0.5, textBoxPadding: 2 };
    const cell: TableCell = { content: tf(13), style: { paddings: 0 } };
    const r = layoutTableFrame({ rows: [{ cells: [cell] }] }, opts);
    const natural = layoutTextFrame({ ...tf(13), width: undefined, wrap: false }, opts);
    expect(r.rows[0].cells[0].width).toBe(natural.content.width);
  });

  test('before / after use the options', () => {
    const opts: LayoutOptions = { advanceQuantum: 0.5, glyphAdvances: true };
    const cell: TableCell = { content: tf(13), before: tf(11), after: tf(11), style: { paddings: 0 } };
    const r = layoutTableFrame({ rows: [{ cells: [cell] }], columnWidths: [600] }, opts);
    const side = layoutTextFrame({ ...tf(11), width: undefined, wrap: false }, opts);
    expect(shape(r.rows[0].cells[0].before!.content)).toEqual(shape(side));
    expect(shape(r.rows[0].cells[0].after!.content)).toEqual(shape(side));
  });

  test('nested tables use the options', () => {
    const opts: LayoutOptions = { advanceQuantum: 0.5, glyphAdvances: true };
    const inner: TableFrame = { rows: [{ cells: [{ content: tf(13), style: { paddings: 0 } }] }], columnWidths: [W] };
    const r = layoutTableFrame({ rows: [{ cells: [{ content: inner, style: { paddings: 0 } }] }] }, opts);
    const plain = layoutTextFrame({ ...tf(13), width: W, wrap: true }, opts);
    expect(shape(r.rows[0].cells[0].nestedTable!.rows[0].cells[0].content)).toEqual(shape(plain));
  });
});
