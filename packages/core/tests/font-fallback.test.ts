/**
 * font-fallback.test.ts — fontFamily fallback list + onMissingFont + warnings.
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { registerUnifont, makeTextFrame } from './helpers.ts';
import { layoutTextFrame } from '@vyaz/core';
import type { Paragraph } from '../src/types/Document.js';
import { FontNotFoundError, fontMetricsProvider } from '@vyaz/core';
beforeAll(async () => {
  await registerUnifont(); // only "Unifont" is registered
});

function para(fontFamily: string | string[]): Paragraph {
  return {
    style: { alignment: 'left', lineHeight: 1.2, spaceBefore: 0, spaceAfter: 0, whiteSpace: 'normal' },
    children: [{ type: 'text', text: 'hello', fontFamily, fontSize: 16, fontWeight: 'normal', fontStyle: 'normal', color: '#000' } as any],
  };
}

describe('font fallback', () => {
  test('single registered family → no warnings', () => {
    const r = layoutTextFrame(makeTextFrame([para('Unifont')]));
    expect(r.warnings).toBeUndefined();
  });

  test('fallback list → uses first registered, records font-fallback', () => {
    const r = layoutTextFrame(makeTextFrame([para(['Helvetica', 'NopeSans', 'Unifont'])]));
    expect(r.warnings).toEqual([
      { type: 'font-fallback', requested: 'Helvetica', used: 'Unifont', runIndex: 0 },
    ]);
    expect(r.lines[0].spans[0].style.fontFamily).toBe('Unifont');
  });

  test('none registered + onMissingFont "throw" (default) → throws', () => {
    expect(() => layoutTextFrame(makeTextFrame([para(['A', 'B'])]))).toThrow(FontNotFoundError);
  });

  test('none registered + onMissingFont "substitute" → font-missing warning, no throw', () => {
    // 'substitute' takes *any* registered family (the first in the shared
    // registry): bun test runs every file in one process, so another file may
    // have registered a family before Unifont.
    const used = fontMetricsProvider.getRegisteredFamilies()[0];
    expect(used).toBeDefined();
    const r = layoutTextFrame(makeTextFrame([para(['A', 'B'])]), { onMissingFont: 'substitute' });
    expect(r.warnings).toEqual([
      { type: 'font-missing', requested: 'A', used, runIndex: 0 },
    ]);
    expect(r.lines[0].spans[0].style.fontFamily).toBe(used);
  });
});
