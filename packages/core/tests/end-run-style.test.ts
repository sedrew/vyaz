/**
 * end-run-style.test.ts — `Paragraph.endRunStyle` (DrawingML `a:endParaRPr`).
 *
 * An empty paragraph has no run to take a size from and used to fall back to
 * `DEFAULT_TEXT_STYLE.fontSize` (12); PowerPoint sizes it by the end mark.
 * The same goes for the empty line after a final `\n` in office mode.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, registerFixtureFonts } from './helpers.ts';
import { layoutTextFrame } from '@vyaz/core';
import type { Paragraph, TextFrame } from '../src/types/Document.js';

beforeAll(async () => {
  await registerUnifont();
  await registerFixtureFonts();
});

const style = { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 } as const;
const textP = (text: string, fontSize: number): Paragraph => ({ style: { ...style }, children: [{ type: 'text', text, fontFamily: 'Roboto', fontSize } as any] });
const emptyP = (end?: Paragraph['endRunStyle']): Paragraph => ({ style: { ...style }, children: [], ...(end ? { endRunStyle: end } : {}) });
const frame = (paragraphs: Paragraph[]): TextFrame => ({ width: 300, paragraphs });
const heights = (f: TextFrame, mode: 'office' | 'browser') => layoutTextFrame(f, { mode }).lines.map((l) => l.height);

describe('endRunStyle — empty paragraph', () => {
  for (const mode of ['office', 'browser'] as const) {
    for (const size of [9, 20]) {
      test(`${mode} ${size}: an empty paragraph with the end style of its neighbours is as tall as their lines`, () => {
        const h = heights(frame([textP('Alpha', size), emptyP({ fontFamily: 'Roboto', fontSize: size }), textP('Beta', size)]), mode);
        expect(h[1]).toBe(h[0]);
        expect(h[2]).toBe(h[0]);
      });
      test(`${mode} ${size}: size only (no family) sizes the empty line too`, () => {
        const h = heights(frame([textP('Alpha', size), emptyP({ fontSize: size })]), mode);
        const dflt = heights(frame([textP('Alpha', size), emptyP()]), mode);
        expect(h[1]).not.toBe(dflt[1]);
        if (mode === 'office') expect(h[1]).toBeCloseTo(1.2 * size, 2); // PowerPoint's 1.2 × size line box
      });
    }
  }

  test('without endRunStyle: unchanged (default 12)', () => {
    const h = heights(frame([textP('Alpha', 20), emptyP()]), 'office');
    expect(h[1]).toBeCloseTo(14.4, 2);
  });

  test('the empty line keeps a span in the end-mark font', () => {
    const r = layoutTextFrame(frame([emptyP({ fontFamily: 'Roboto', fontSize: 20 })]), { mode: 'office' });
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].spans[0]?.style.fontFamily).toBe('Roboto');
    expect(r.lines[0].spans[0]?.style.fontSize).toBe(20);
  });
});

describe('endRunStyle — the empty line after a final \\n (office)', () => {
  test('takes the end style instead of the run holding the \\n', () => {
    const p: Paragraph = { ...textP('Alpha\n', 20), endRunStyle: { fontSize: 9 } };
    const [first, last] = heights(frame([p]), 'office');
    const ref = heights(frame([textP('x', 9)]), 'office')[0];
    expect(last).toBe(ref);
    expect(first).not.toBe(ref);
    const without = heights(frame([textP('Alpha\n', 20)]), 'office');
    expect(without[1]).toBe(without[0]);
  });

  test('a line with text is not affected', () => {
    const a = layoutTextFrame(frame([{ ...textP('Alpha', 20), endRunStyle: { fontSize: 40 } }]), { mode: 'office' });
    const b = layoutTextFrame(frame([textP('Alpha', 20)]), { mode: 'office' });
    expect(a.lines.map((l) => [l.height, l.baseline])).toEqual(b.lines.map((l) => [l.height, l.baseline]));
  });
});
