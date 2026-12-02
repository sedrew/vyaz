/**
 * autofit-option.test.ts — layoutTextFrame(frame, { autofit }).
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, makeParagraph, makeTextFrame } from './helpers.ts';
import { layoutTextFrame } from '@vyaz/core';
import { applyScale } from '@vyaz/core';
import { applyScaleExact, exactScaler } from '../src/layout/AutoFitEngine.js';
beforeAll(async () => {
  await registerUnifont();
});

const big = () =>
  makeTextFrame(
    Array.from({ length: 10 }, () => makeParagraph('The quick brown fox jumps', { fontFamily: 'Unifont', fontSize: 24 })),
    { width: 300, height: 120 },
  );

describe('autofit option', () => {
  test('content already fits → scale 1, not clamped', () => {
    const frame = makeTextFrame([makeParagraph('Hi', { fontFamily: 'Unifont', fontSize: 12 })], {
      width: 400,
      height: 200,
    });
    const r = layoutTextFrame(frame, { autofit: true });
    expect(r.autofit).toEqual({ scale: 1, clampedToMin: false });
    expect(r.overflow.vertical).toBe(false);
  });

  test('overflowing content → scale < 1 and result fits', () => {
    const r = layoutTextFrame(big(), { autofit: true });
    expect(r.autofit!.scale).toBeLessThan(1);
    expect(r.autofit!.clampedToMin).toBe(false);
    expect(r.content.height).toBeLessThanOrEqual(120 + 0.5);
    expect(r.overflow.vertical).toBe(false);
  });

  test('minFontSize floor that still overflows → clampedToMin', () => {
    // 24px * (20/24) = 20px min → still way too much text for a 120px box.
    // The floor rounds up to the 1% fontScale grid (0.8333 → 0.84), so the clamped
    // layout stays at or above minFontSize instead of dipping under it.
    const r = layoutTextFrame(big(), { autofit: { minFontSize: 20 } });
    expect(r.autofit!.clampedToMin).toBe(true);
    expect(r.autofit!.scale).toBe(0.84);
    for (const span of r.lines.flatMap((l) => l.spans)) {
      expect(span.style.fontSize).toBeGreaterThanOrEqual(20);
    }
  });

  test('the reported scale is on the 1% fontScale grid and was applied as-is', () => {
    const r = layoutTextFrame(big(), { autofit: true });
    const scale = r.autofit!.scale;
    expect(Math.abs(scale * 100 - Math.round(scale * 100))).toBeLessThan(1e-6);
    // Re-scaling the source frame by the reported scale reproduces the same content.
    const again = layoutTextFrame(applyScale(big(), scale), { autofit: undefined });
    expect(again.content).toEqual(r.content);
  });

  test('no autofit option → result.autofit is undefined', () => {
    const r = layoutTextFrame(big());
    expect(r.autofit).toBeUndefined();
  });
});

describe('applyScale clone semantics', () => {
  // The scaled copy used to be `JSON.parse(JSON.stringify(frame))`; the faster
  // clone has to keep every quirk of that round trip, since layout reads it.
  const viaJson = (frame: any, scale: number) => {
    const c = JSON.parse(JSON.stringify(frame));
    for (const p of c.paragraphs) for (const r of p.children) if (typeof r.fontSize === 'number') r.fontSize = Math.round(r.fontSize * scale * 100) / 100;
    if (c.defaultStyle?.fontSize) c.defaultStyle.fontSize = Math.round(c.defaultStyle.fontSize * scale * 100) / 100;
    return c;
  };
  const json = (v: any) => JSON.stringify(v);

  test('plain frame: same structure and key order, fresh objects', () => {
    const f: any = big();
    f.defaultStyle = { fontSize: 13 };
    const a = applyScale(f, 0.37);
    expect(json(a)).toBe(json(viaJson(f, 0.37)));
    expect(a.paragraphs[0]).not.toBe(f.paragraphs[0]);
    expect(a.paragraphs[0].children[0]).not.toBe(f.paragraphs[0].children[0]);
  });

  test('undefined / function / non-finite / -0 values follow JSON', () => {
    const f: any = big();
    const r = f.paragraphs[0].children[0];
    r.fontFamily = undefined;
    r.onClick = () => 1;
    r.letterSpacing = -0;
    r.baselineShift = NaN;
    f.paragraphs[0].style.extra = [undefined, Infinity, () => 0, 1];
    const a: any = applyScale(f, 0.5);
    const b = viaJson(f, 0.5);
    expect(a).toEqual(b);
    expect(json(a)).toBe(json(b));
    expect('fontFamily' in a.paragraphs[0].children[0]).toBe(false);
    expect('onClick' in a.paragraphs[0].children[0]).toBe(false);
    expect(Object.is(a.paragraphs[0].children[0].letterSpacing, 0)).toBe(true);
    expect(a.paragraphs[0].children[0].baselineShift).toBeNull();
    expect(a.paragraphs[0].style.extra).toEqual([null, null, null, 1]);
  });

  test('toJSON / class instances take the JSON path', () => {
    const f: any = big();
    f.meta = { when: new Date(0), m: new Map([[1, 2]]) };
    const a: any = applyScale(f, 0.5);
    expect(a.meta).toEqual({ when: '1970-01-01T00:00:00.000Z', m: {} });
  });

  test('a cycle still throws like JSON.stringify', () => {
    const f: any = big();
    f.self = f;
    expect(() => applyScale(f, 0.5)).toThrow(TypeError);
  });
});

describe('exactScaler', () => {
  test('equals applyScaleExact at every scale, and leaves the source alone', () => {
    const f: any = big();
    f.defaultStyle = { fontSize: 13.3333 };
    f.paragraphs[1].children[0].color = undefined;
    const before = JSON.stringify(f);
    const scaler = exactScaler(f);
    for (const s of [0.1, 0.37, 0.5, 0.94, 0.99]) {
      expect(JSON.stringify(scaler(s))).toBe(JSON.stringify(applyScaleExact(f, s)));
      expect(layoutTextFrame(scaler(s))).toEqual(layoutTextFrame(applyScaleExact(f, s)));
    }
    expect(JSON.stringify(f)).toBe(before);
  });
});
