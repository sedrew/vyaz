/**
 * create-engine.test.ts — createLayoutEngine: isolation, cache bound, parity.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, makeTextFrame, makeParagraph } from './helpers.ts';
import { layoutTextFrame } from '@vyaz/core';
import { createLayoutEngine } from '@vyaz/core';
beforeAll(async () => {
  await registerUnifont();
});

const frame = () =>
  makeTextFrame([makeParagraph('Hello World How Are You', { fontFamily: 'Unifont', fontSize: 16 })], {
    width: 200,
  });

describe('createLayoutEngine', () => {
  test('produces the same result as layoutTextFrame', () => {
    const a = layoutTextFrame(frame());
    const b = createLayoutEngine().layout(frame());
    expect(JSON.stringify(b.lines)).toBe(JSON.stringify(a.lines));
    expect(b.content.width).toBe(a.content.width);
    expect(b.content.height).toBe(a.content.height);
  });

  test('two engines are independent and clearCache() works', () => {
    const e1 = createLayoutEngine();
    const e2 = createLayoutEngine({ cache: { max: 8 } });
    const r1 = e1.layout(frame());
    const r2 = e2.layout(frame());
    expect(r1.lines.length).toBe(r2.lines.length);
    e1.clearCache(); // must not throw, must not affect e2's next layout
    const r1b = e1.layout(frame());
    expect(r1b.lines.length).toBe(r1.lines.length);
  });

  test('respects glyphAdvances option', () => {
    const withAdv = createLayoutEngine().layout(frame(), { glyphAdvances: true });
    const withoutAdv = createLayoutEngine().layout(frame());
    const span = (r: typeof withAdv) => r.lines[0].spans.find((s) => s.type === 'text')!;
    expect(span(withAdv).glyphAdvances).toBeDefined();
    expect(span(withoutAdv).glyphAdvances).toBeUndefined();
  });
});

describe('prepared-line cache reuse', () => {
  // The cache key is rebuilt only when a paragraph's key inputs change; an
  // in-place edit of the same objects must still be seen.
  const fresh = (f: ReturnType<typeof frame>) => createLayoutEngine().layout(JSON.parse(JSON.stringify(f)));
  const same = (a: unknown, b: unknown) => expect(JSON.stringify(a)).toBe(JSON.stringify(b));

  test('editing a run in place (text, size, spacing, white-space) re-prepares', () => {
    const engine = createLayoutEngine();
    const f = frame();
    const run = f.paragraphs[0].children[0] as any;
    engine.layout(f);
    run.text = 'Completely different words here';
    same(engine.layout(f).lines, fresh(f).lines);
    run.fontSize = 22;
    same(engine.layout(f).lines, fresh(f).lines);
    run.letterSpacing = 2;
    same(engine.layout(f).lines, fresh(f).lines);
    f.paragraphs[0].style.whiteSpace = 'pre-wrap';
    run.text = 'spaces   kept   here';
    same(engine.layout(f).lines, fresh(f).lines);
  });

  test('every prepare input is in the key: one engine, variants in a row, each as from a fresh engine', () => {
    const engine = createLayoutEngine();
    const base = frame();
    const variants: Array<(r: any, p: any) => void> = [
      () => {},
      (r) => { r.textTransform = 'uppercase'; },
      (r) => { r.script = 'super'; },
      (r) => { r.letterSpacing = 1.5; },
      (r) => { r.fontWeight = 'bold'; },
      (r) => { r.fontStyle = 'italic'; },
      (r) => { r.fontSize = 9; },
      (_r, p) => { p.style.overflowWrap = 'break-word'; },
      (_r, p) => { p.style.whiteSpace = 'pre-wrap'; },
      (_r, p) => { p.style.hyphenBreak = false; },
      (_r, p) => { p.style.wordBreak = 'keep-all'; },
      (_r, p) => { p.children.push({ type: 'inline-box', text: '', fontFamily: 'Unifont', fontSize: 16, inlineWidget: { width: 40, height: 10 } }); },
      (_r, p) => { p.children.push({ type: 'inline-box', text: '', fontFamily: 'Unifont', fontSize: 16, inlineWidget: { width: 90, height: 10 } }); },
    ];
    for (const v of variants) {
      const f = JSON.parse(JSON.stringify(base));
      f.width = 120;
      v(f.paragraphs[0].children[0], f.paragraphs[0]);
      same(engine.layout(f).lines, fresh(f).lines);
    }
  });

  test('adding a run to the same children array re-prepares', () => {
    const engine = createLayoutEngine();
    const f = frame();
    engine.layout(f);
    f.paragraphs[0].children.push({ ...(f.paragraphs[0].children[0] as any), text: ' and more' });
    same(engine.layout(f).lines, fresh(f).lines);
  });
});
