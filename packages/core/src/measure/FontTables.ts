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

/** Marks a slot that was not looked up yet (a real advance is never −∞). */
const UNSET = -Infinity;

/** Code point → advance (font units); `NaN` = the font has no glyph for it. */
export class AdvanceTable {
  private readonly pages: Array<Float64Array | undefined> = [];
  private readonly astral = new Map<number, number>();

  constructor(private readonly raw: any) {}

  /** fontkit's advance for `cp` in font units, or `NaN` when the cmap has no glyph. */
  advance(cp: number): number {
    if (cp > 0xffff) {
      let v = this.astral.get(cp);
      if (v === undefined) {
        v = this.lookup(cp);
        this.astral.set(cp, v);
      }
      return v;
    }
    const hi = cp >> 8;
    let page = this.pages[hi];
    if (page === undefined) {
      page = new Float64Array(256).fill(UNSET);
      this.pages[hi] = page;
    }
    let v = page[cp & 0xff];
    if (v === UNSET) {
      v = this.lookup(cp);
      page[cp & 0xff] = v;
    }
    return v;
  }

  /** Whether the font's cmap maps `cp` (fontkit `hasGlyphForCodePoint`). */
  has(cp: number): boolean {
    const v = this.advance(cp);
    return v === v;
  }

  private lookup(cp: number): number {
    const raw = this.raw;
    // (a mapped glyph always has an hmtx/HVAR advance; `?? NaN` only guards the type)
    return raw.hasGlyphForCodePoint(cp) ? raw.glyphForCodePoint(cp).advanceWidth ?? NaN : NaN;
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
