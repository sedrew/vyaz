/**
 * table-cell-slots.test.ts — `TableCellStyle.slots` / `slotGap`.
 * `'overlay'` (default): `before` / `after` sit on the content's edges and
 * take no room. `'reserve'`: their natural width + `slotGap` is added to the
 * content inset and to the column's natural width.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, makeParagraph, makeTextFrame } from './helpers.ts';
import { layoutTableFrame } from '@vyaz/core';
import type { TableFrame, TableCell, TableCellStyle } from '../src/types/TableTypes.js';

beforeAll(async () => {
  await registerUnifont();
});

const tf = (text: string) => makeTextFrame([makeParagraph(text, { fontFamily: 'Unifont', fontSize: 16 })]);
const cell = (style: TableCellStyle = {}, slots = { before: '●', after: '✓' }): TableCell => ({
  content: tf('Status text'),
  ...(slots.before ? { before: tf(slots.before) } : {}),
  ...(slots.after ? { after: tf(slots.after) } : {}),
  style: { paddings: [4, 6], ...style },
});
const one = (c: TableCell, extra: Partial<TableFrame> = {}) => layoutTableFrame({ rows: [{ cells: [c] }], ...extra }).rows[0].cells[0];

describe('slots', () => {
  test("default 'overlay': unchanged — before sits on the content's left edge, no room reserved", () => {
    const c = one(cell());
    const plain = one({ content: tf('Status text'), style: { paddings: [4, 6] } });
    expect(c.width).toBe(plain.width);
    expect(c.contentInset).toEqual(plain.contentInset);
    expect(c.before!.x).toBe(c.x + 6);
  });

  test("'reserve': content inset grows by slot width + gap, column grows, slots at the padding edge", () => {
    const over = one(cell());
    const res = one(cell({ slots: 'reserve', slotGap: 3 }));
    const bw = res.before!.content.content.width, aw = res.after!.content.content.width;
    expect(res.contentInset!.left).toBeCloseTo(6 + bw + 3, 6);
    expect(res.contentInset!.right).toBeCloseTo(6 + aw + 3, 6);
    expect(res.width).toBeCloseTo(over.width + bw + aw + 6, 6);
    expect(res.before!.x).toBe(res.x + 6);
    expect(res.after!.x).toBeCloseTo(res.x + res.width - 6 - aw, 6);
    // the content starts after the marker
    expect(res.x + res.contentInset!.left).toBeGreaterThanOrEqual(res.before!.x + bw);
  });

  test("'reserve' with fixed column widths: the content wraps in the narrower room", () => {
    const res = one(cell({ slots: 'reserve' }), { columnWidths: [120] });
    const bw = res.before!.content.content.width, aw = res.after!.content.content.width;
    expect(res.content.frame.width).toBeCloseTo(120 - 12 - bw - aw, 6);
  });

  test('cascades from defaultCellStyle; a cell can opt back out', () => {
    const t: TableFrame = { defaultCellStyle: { slots: 'reserve', slotGap: 2 }, rows: [{ cells: [cell(), cell({ slots: 'overlay' })] }] };
    const [a, b] = layoutTableFrame(t).rows[0].cells;
    expect(a.contentInset!.left).toBeGreaterThan(6);
    expect(b.contentInset!.left).toBe(6);
  });

  test("'reserve' without slots changes nothing; a missing side reserves nothing", () => {
    const none = one({ content: tf('Status text'), style: { paddings: [4, 6], slots: 'reserve', slotGap: 5 } });
    expect(none.contentInset).toEqual({ top: 4, right: 6, bottom: 4, left: 6 });
    const onlyBefore = one(cell({ slots: 'reserve' }, { before: '●', after: '' }));
    expect(onlyBefore.contentInset!.right).toBe(6);
  });
});
