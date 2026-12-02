/**
 * FontTables.ts — precompiled per-font lookup tables for the measure hot path.
 *
 * fontkit answers `hasGlyphForCodePoint` / `glyphForCodePoint(cp).advanceWidth`
 * by walking the cmap subtable through restructure's `LazyArray` (decoding
 * from the font buffer on every call) and then the glyph's metrics — two cmap
 * walks per code point. The `advance` profile and the per-glyph advance array
 * did that for every character of every measured piece, every layout: in a
 * browser-mode deck it was ~40% of the profile.
 *
 * {@link advanceTableOf} memoises, per fontkit font object (so per variation /
 * optical-size instance), the one thing those paths read: code point →
 * advance in font units, or "no glyph". Pages of 256 code points are filled
 * lazily from fontkit itself, so values are fontkit's own, bit for bit — the
 * table is a cache in front of fontkit, not a re-implementation of cmap/hmtx/HVAR.
 */

import { codePointAdvance } from './FontEngine.js';

/**
 * Code point → advance (font units); `NaN` = the font has no glyph for it.
 * Backed by FontEngine's per-font code-point memo, so the advance path and
 * the shape-table shortcut share one cache.
 */
export class AdvanceTable {
  constructor(private readonly raw: any) {}

  /** fontkit's advance for `cp` in font units, or `NaN` when the cmap has no glyph. */
  advance(cp: number): number {
    const v = codePointAdvance(this.raw, cp);
    return v === null ? NaN : v;
  }

  /** Whether the font's cmap maps `cp` (fontkit `hasGlyphForCodePoint`). */
  has(cp: number): boolean {
    return codePointAdvance(this.raw, cp) !== null;
  }
}

const tables = new WeakMap<object, AdvanceTable>();
// Consecutive calls overwhelmingly hit the same font.
let lastRaw: object | null = null;
let lastTable: AdvanceTable | null = null;

/** The advance table of a fontkit font object (created on first use, kept for its lifetime). */
export function advanceTableOf(raw: object): AdvanceTable {
  if (raw === lastRaw) return lastTable!;
  let t = tables.get(raw);
  if (t === undefined) {
    t = new AdvanceTable(raw);
    tables.set(raw, t);
  }
  lastRaw = raw;
  lastTable = t;
  return t;
}
