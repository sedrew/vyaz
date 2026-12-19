/**
 * table-cell-borders.test.ts — `TableLayoutOptions.cellBorders`.
 * `'inset'` (default): the border pushes the content in (CSS border-box).
 * `'overlay'` (PowerPoint): the border is drawn on the cell edge, the text is
 * placed by the padding (cell margins) only — same as a borderless cell.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, makeParagraph, makeTextFrame } from './helpers.ts';
import { layoutTableFrame } from '@vyaz/core';
import type { TableFrame, TableCell, TableCellStyle } from '../src/types/TableTypes.js';

beforeAll(async () => {
  await registerUnifont();
});

const cell = (text: string, style: TableCellStyle = {}): TableCell => ({
  content: makeTextFrame([makeParagraph(text, { fontFamily: 'Unifont', fontSize: 16 })]),
  style: { paddings: [3.6, 7.2], ...style },
});

const bordered: TableCellStyle = { borderWidths: [0.25, 2, 4, 6], borderColors: '#000' };
const table = (style: TableCellStyle, columnWidths?: number[]): TableFrame => ({
  rows: [{ cells: [cell('alpha beta gamma delta', style), cell('x', style)] }],
  ...(columnWidths ? { columnWidths } : {}),
});

describe('cellBorders', () => {
  test("default is 'inset': the border adds to the content inset", () => {
    const r = layoutTableFrame(table(bordered));
    const c = r.rows[0].cells[0];
    expect(c.contentInset).toEqual({ top: 3.6 + 0.25, right: 7.2 + 2, bottom: 3.6 + 4, left: 7.2 + 6 });
    expect(c.width).toBeCloseTo(c.content.content.width + 7.2 * 2 + 2 + 6, 6);
  });

  test("'overlay': content inset = padding only, layout identical to a borderless table", () => {
    const over = layoutTableFrame(table(bordered), { cellBorders: 'overlay' });
    const none = layoutTableFrame(table({}));
    const c = over.rows[0].cells[0];
    expect(c.contentInset).toEqual({ top: 3.6, right: 7.2, bottom: 3.6, left: 7.2 });
    expect(c.border).toBeDefined(); // still painted
    expect(over.width).toBe(none.width);
    expect(over.height).toBe(none.height);
    for (let i = 0; i < 2; i++) {
      const a = over.rows[0].cells[i], b = none.rows[0].cells[i];
      expect([a.x, a.y, a.width, a.height]).toEqual([b.x, b.y, b.width, b.height]);
      expect(a.content.lines.map((l) => [l.x, l.y, l.width])).toEqual(b.content.lines.map((l) => [l.x, l.y, l.width]));
    }
  });

  test("'overlay' with fixed column widths: text wraps at width − margins, not − borders", () => {
    const over = layoutTableFrame(table(bordered, [120, 40]), { cellBorders: 'overlay' });
    const inset = layoutTableFrame(table(bordered, [120, 40]));
    expect(over.rows[0].cells[0].content.frame.width).toBeCloseTo(120 - 14.4, 6);
    expect(inset.rows[0].cells[0].content.frame.width).toBeCloseTo(120 - 14.4 - 8, 6);
  });

  test("'overlay' reaches nested tables", () => {
    const inner = table(bordered);
    const outer: TableFrame = { rows: [{ cells: [{ content: inner, style: { paddings: 0 } }] }] };
    const r = layoutTableFrame(outer, { cellBorders: 'overlay' });
    expect(r.rows[0].cells[0].nestedTable!.rows[0].cells[0].contentInset!.left).toBe(7.2);
  });
});
