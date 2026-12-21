/**
 * FontEngine.ts — unified facade over fontkit.
 *
 * Is the single entry point for all fontkit operations:
 *   - create(buffer) → font face
 *   - getGlyphAdvance(font, codePoint) → per‑glyph advance
 *   - getMetrics(font) → structured metric values
 *
 * fontkit works in both Node.js (native addon) and browser (dist/browser-module.mjs).
 * Bundlers pick the correct entry automatically when `package.json` browser map
 * is removed (or when the import is not blocked by stubs).
 */

import type { FontMetrics } from '../types/FontTypes.js';

// ── Missing-glyph policy ───────────────────────────────────────────────

/**
 * Factor used when a glyph is not present in the font.
 * Multiplied by fontSize to estimate the missing glyph's advance.
 *
 * Lives here, in the fontkit facade, so every measurement path can share one
 * definition without importing FontMetricsProvider (which installs globals as
 * an import side effect).
 */
export const MISSING_GLYPH_FACTOR = 0.5;

// ── Internal font object shape ─────────────────────────────────────────
// We keep fontkit.Font opaque — users of FontEngine never import fontkit.

/** Opaque font face handle returned by FontEngine.create() */
export interface FontFace {
  /** fontkit font object (private — not meant for direct access) */
  readonly _raw: any;
  /** Cached values extracted once after creation */
  readonly unitsPerEm: number;
  readonly ascent: number;
  readonly descent: number;
  readonly capHeight: number;
  readonly winAscent: number | null;
  readonly winDescent: number | null;
  /** OS/2 typoAscender / typoDescender (font units) — null when the font has no OS/2 table. */
  readonly typoAscent: number | null;
  readonly typoDescent: number | null;
  /**
   * OS/2 `fsSelection` bit 7 — the font's own declaration that renderers
   * should use its typo metrics (not win/hhea) for line spacing. `null` when
   * the font has no OS/2 table. See FontTypes.ts `FontMetrics.useTypoMetrics`
   * for why this matters (it's why Unifont, the one oracle font with this bit
   * set, doesn't fit the same office-mode baseline-ratio formula as the rest).
   */
  readonly useTypoMetrics: boolean | null;
  /**
   * Decoration geometry in font units, font-table signs: `post.underlinePosition`
   * (top of the underline, negative = below the baseline) / `underlineThickness`,
   * `OS/2.yStrikeoutPosition` (top of the strikeout, above the baseline) /
   * `yStrikeoutSize`. `null` when the table is missing.
   */
  readonly underlinePosition: number | null;
  readonly underlineThickness: number | null;
  readonly strikeoutPosition: number | null;
  readonly strikeoutSize: number | null;
  /**
   * Set when the font has an `opsz` axis that registration left free: the
   * un-instanced master plus the registered axes, so {@link opticalSizeInstance}
   * can pin `opsz` to the used font size (CSS `font-optical-sizing: auto`).
   */
  readonly _opticalSize?: {
    readonly min: number;
    readonly max: number;
    readonly base: any;
    readonly variation: Record<string, number> | undefined;
  };
}

// ── FontEngine ─────────────────────────────────────────────────────────

let _fontkitModule: any | null = null;

/**
 * Lazily import fontkit (avoids top‑level side‑effects in bundlers).
 * fontkit exposes both CJS and ESM browser builds — bundlers resolve
 * the correct entry from package.json exports.
 */
async function _getFontkit(): Promise<any> {
  if (_fontkitModule) return _fontkitModule;
  const mod = await import('fontkit');
  _fontkitModule = mod.default || mod;
  return _fontkitModule;
}

/**
 * Extract metric values from a raw fontkit font object.
 */
function _extractMetrics(raw: any): {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  capHeight: number;
  winAscent: number | null;
  winDescent: number | null;
  typoAscent: number | null;
  typoDescent: number | null;
  useTypoMetrics: boolean | null;
  underlinePosition: number | null;
  underlineThickness: number | null;
  strikeoutPosition: number | null;
  strikeoutSize: number | null;
} {
  const os2 = raw['OS/2'];
  const post = raw.post;
  return {
    unitsPerEm: raw.unitsPerEm,
    ascent: raw.ascent,
    descent: raw.descent,
    capHeight: raw.capHeight ?? raw.ascent,
    winAscent: os2?.winAscent ?? null,
    winDescent: os2?.winDescent ?? null,
    typoAscent: os2?.typoAscender ?? null,
    typoDescent: os2?.typoDescender ?? null,
    useTypoMetrics: os2?.fsSelection?.useTypoMetrics ?? null,
    underlinePosition: post ? post.underlinePosition ?? null : null,
    underlineThickness: post?.underlineThickness ? post.underlineThickness : null,
    strikeoutPosition: os2 ? os2.yStrikeoutPosition ?? null : null,
    strikeoutSize: os2?.yStrikeoutSize ? os2.yStrikeoutSize : null,
  };
}

/**
 * Decoration metrics in px (y down from the baseline, top edge of each
 * stroke) — see `FontMetrics.underlineTop`.
 */
export function decorationMetrics(font: FontFace, scale: number): Pick<FontMetrics, 'underlineTop' | 'underlineThickness' | 'strikeoutTop' | 'strikeoutThickness'> {
  return {
    underlineTop: font.underlinePosition != null ? -font.underlinePosition * scale : undefined,
    underlineThickness: font.underlineThickness != null ? font.underlineThickness * scale : undefined,
    strikeoutTop: font.strikeoutPosition != null ? -font.strikeoutPosition * scale : undefined,
    strikeoutThickness: font.strikeoutSize != null ? font.strikeoutSize * scale : undefined,
  };
}

/**
 * Get a glyph handle for a code point.
 * Returns null when the glyph is not present.
 *
 * fontkit's `glyphForCodePoint` never returns null — an unmapped code point
 * yields the `.notdef` glyph (id 0), whose `advanceWidth` is a font-specific
 * box width unrelated to what a browser will paint from its fallback stack.
 * Gate on `hasGlyphForCodePoint` so callers can apply {@link MISSING_GLYPH_FACTOR}
 * instead of trusting that box width.
 */
function _getGlyph(raw: any, codePoint: number): any | null {
  return raw.hasGlyphForCodePoint(codePoint) ? raw.glyphForCodePoint(codePoint) : null;
}

/**
 * Unicode `Default_Ignorable_Code_Point` (DerivedCoreProperties), minus U+00AD
 * (the soft hyphen has its own break-time handling): bidi controls
 * (U+200E/F, U+202A–E, U+2066–9), ZWSP / ZWJ / ZWNJ, word joiner, variation
 * selectors, BOM, tags… A browser paints none of them and gives them no
 * advance, even when the font has no glyph — so neither may the
 * missing-glyph estimate.
 *
 * @internal
 */
export function isDefaultIgnorable(cp: number): boolean {
  if (cp < 0x034f) return false;
  return cp === 0x034f || cp === 0x061c || (cp >= 0x115f && cp <= 0x1160) ||
    (cp >= 0x17b4 && cp <= 0x17b5) || (cp >= 0x180b && cp <= 0x180f) ||
    (cp >= 0x200b && cp <= 0x200f) || (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) || cp === 0x3164 || (cp >= 0xfe00 && cp <= 0xfe0f) ||
    cp === 0xfeff || cp === 0xffa0 || (cp >= 0xfff0 && cp <= 0xfff8) ||
    (cp >= 0x1bca0 && cp <= 0x1bca3) || (cp >= 0x1d173 && cp <= 0x1d17a) ||
    (cp >= 0xe0000 && cp <= 0xe0fff);
}

// ── Code-point advance memo ────────────────────────────────────────────
//
// `hasGlyphForCodePoint` + `glyphForCodePoint(cp).advanceWidth` walks fontkit's
// cmap and hmtx through restructure's LazyArray on every call — the single
// hottest thing in an `advance`-profile layout. The answer is a pure function
// of the (immutable) font instance and the code point, so it is memoised per
// raw font in 256-entry pages: NaN = not looked up yet, −Infinity = the font
// has no glyph for it (fontkit would hand back `.notdef`).

const PAGE_BITS = 8;
const PAGE_SIZE = 1 << PAGE_BITS;
const PAGE_MASK = PAGE_SIZE - 1;
const _advancePages = new WeakMap<object, Array<Float64Array | undefined>>();
let _lastAdvanceRaw: object | null = null;
let _lastAdvancePages: Array<Float64Array | undefined> | null = null;

/**
 * Advance width (font units) of `codePoint` in the raw fontkit font, or `null`
 * when the font does not map it — exactly
 * `raw.hasGlyphForCodePoint(cp) ? raw.glyphForCodePoint(cp).advanceWidth ?? null : null`,
 * memoised — except that an unmapped default-ignorable code point
 * ({@link isDefaultIgnorable}) answers `0`.
 *
 * @internal
 */
export function codePointAdvance(raw: any, codePoint: number): number | null {
  let pages: Array<Float64Array | undefined>;
  if (raw === _lastAdvanceRaw) {
    pages = _lastAdvancePages!;
  } else {
    let p = _advancePages.get(raw);
    if (p === undefined) {
      p = [];
      _advancePages.set(raw, p);
    }
    pages = p;
    _lastAdvanceRaw = raw;
    _lastAdvancePages = p;
  }
  const pi = codePoint >>> PAGE_BITS;
  let page = pages[pi];
  if (page === undefined) {
    page = new Float64Array(PAGE_SIZE).fill(NaN);
    pages[pi] = page;
  }
  const slot = codePoint & PAGE_MASK;
  let v = page[slot];
  if (v !== v) {
    // NaN: first lookup
    const adv = raw.hasGlyphForCodePoint(codePoint) ? raw.glyphForCodePoint(codePoint).advanceWidth : null;
    // A default-ignorable code point the font doesn't map is still zero-width, not "missing".
    v = adv == null ? (isDefaultIgnorable(codePoint) ? 0 : -Infinity) : adv;
    page[slot] = v;
  }
  return v === -Infinity ? null : v;
}

// ── Public API ─────────────────────────────────────────────────────────

/**
 * Create a font face from a binary buffer.
 *
 * @param buffer  Font file bytes (ArrayBuffer in browser, Uint8Array/Buffer in Node.js)
 * @param opts.variation  For a variable font, axis values to instance before use
 *   (e.g. `{ wght: 700, wdth: 100 }`). Ignored when the font has no axes. Every
 *   downstream call — `glyphForCodePoint`, `layout`, metric extraction — then
 *   sees the instanced master, matching what a browser renders for that weight.
 * @returns       Opaque FontFace handle
 */
export async function createFontFace(
  buffer: ArrayBuffer | Uint8Array,
  opts?: { variation?: Record<string, number> },
): Promise<FontFace> {
  const fontkit = await _getFontkit();
  const base = fontkit.create(buffer);
  let raw = base;
  if (opts?.variation && raw.variationAxes && Object.keys(raw.variationAxes).length > 0) {
    raw = raw.getVariation(opts.variation);
  }
  const metrics = _extractMetrics(raw);
  const opszAxis = base.variationAxes?.opsz;
  const freeOpsz = opszAxis && !(opts?.variation && 'opsz' in opts.variation);
  return {
    _raw: raw,
    ...metrics,
    ...(freeOpsz ? { _opticalSize: { min: opszAxis.min, max: opszAxis.max, base, variation: opts?.variation } } : {}),
  };
}

const _opticalSizeCache = new WeakMap<FontFace, Map<number, FontFace>>();

/**
 * The instance a browser actually uses for `font` at `fontSize`: Chrome applies
 * `font-optical-sizing: auto`, i.e. `opsz = clamp(fontSize, axis.min, axis.max)`
 * for a font whose `opsz` axis is not pinned. Inter at 18px is 1.6% narrower
 * on `opsz` 18 than on its default 14 — enough to move a line break.
 * Returns `font` itself when it has no free `opsz` axis. Cached per size.
 */
export function opticalSizeInstance(font: FontFace, fontSize: number): FontFace {
  const os = font._opticalSize;
  if (!os) return font;
  const opsz = Math.max(os.min, Math.min(os.max, fontSize));
  let bySize = _opticalSizeCache.get(font);
  if (!bySize) _opticalSizeCache.set(font, (bySize = new Map()));
  let inst = bySize.get(opsz);
  if (!inst) {
    const raw = os.base.getVariation({ ...os.variation, opsz });
    inst = { _raw: raw, ..._extractMetrics(raw) };
    bySize.set(opsz, inst);
  }
  return inst;
}

// ── Shaping ───────────────────────────────────────────────────────────

/** One shaped glyph: its id and its post-GPOS advance / offset, in font units. */
export interface ShapedGlyph {
  glyphId: number;
  xAdvance: number;
  xOffset: number;
}

/** Result of {@link shapeRun}: total advance + per-glyph detail, in font units. */
export interface ShapedRun {
  /** Sum of every glyph's xAdvance after kerning / ligature substitution. */
  advanceWidth: number;
  glyphs: ShapedGlyph[];
}

/**
 * Shape `text` through fontkit's OpenType layout engine — the same GPOS kerning
 * and GSUB substitutions (`liga`, `clig`, `calt`, `ccmp`) a browser applies by
 * default. Use this instead of summing {@link getGlyphAdvance} when the measured
 * width has to line up with what the browser will actually paint.
 *
 * Widths are in font units; multiply by `fontSize / unitsPerEm`.
 *
 * @param opts.features  OpenType feature overrides, e.g. `{ liga: false }` to
 *   emulate `text-rendering: optimizeSpeed`. Omit for browser-default behaviour.
 */
export function shapeRun(
  font: FontFace,
  text: string,
  opts?: { features?: Record<string, boolean>; script?: string; language?: string },
): ShapedRun {
  if (!text) return { advanceWidth: 0, glyphs: [] };
  // fontkit writes its plan's features into the object it is handed: pass a copy
  const run = font._raw.layout(text, opts?.features ? { ...opts.features } : undefined, opts?.script, opts?.language);
  const glyphs: ShapedGlyph[] = [];
  let advanceWidth = 0;
  const positions = run.positions ?? [];
  for (let i = 0; i < run.glyphs.length; i++) {
    const pos = positions[i] ?? { xAdvance: run.glyphs[i].advanceWidth, xOffset: 0 };
    advanceWidth += pos.xAdvance;
    glyphs.push({ glyphId: run.glyphs[i].id, xAdvance: pos.xAdvance, xOffset: pos.xOffset ?? 0 });
  }
  return { advanceWidth, glyphs };
}

/**
 * Get the advance width (in font units) for a single code point.
 *
 * @returns advance width in font units, or `null` if the glyph is missing
 */
export function getGlyphAdvance(font: FontFace, codePoint: number): number | null {
  const glyph = _getGlyph(font._raw, codePoint);
  if (!glyph) return null;
  return glyph.advanceWidth;
}

/**
 * Compute pixel‑scale metrics for a given font size.
 */
export function computePixelMetrics(font: FontFace, fontSize: number, mode: 'browser' | 'office'): FontMetrics {
  const scale = fontSize / font.unitsPerEm;

  // Unitless — no scaling. Guarded against a broken/placeholder OS/2 table
  // (typoDescender >= typoAscender, or winAscent+winDescent <= 0, would divide by <= 0).
  let typoAscFrac: number | undefined;
  if (font.typoAscent != null && font.typoDescent != null) {
    const span = font.typoAscent - font.typoDescent;
    if (span > 0) typoAscFrac = font.typoAscent / span;
  }
  let winAscFrac: number | undefined;
  if (font.winAscent != null && font.winDescent != null) {
    const span = font.winAscent + font.winDescent;
    if (span > 0) winAscFrac = font.winAscent / span;
  }
  const useTypoMetrics = font.useTypoMetrics ?? undefined;

  if (mode === 'office' && font.winAscent != null && font.winDescent != null) {
    return {
      ascent: font.winAscent * scale * 1.078,
      descent: Math.abs(font.winDescent) * scale * 1.078,
      capHeight: (font.capHeight ?? font.ascent) * scale,
      unitsPerEm: font.unitsPerEm,
      sourceTable: 'OS/2',
      typoAscFrac,
      winAscFrac,
      useTypoMetrics,
      ...decorationMetrics(font, scale),
    };
  }

  // browser mode (or Office fallback when OS/2 is absent)
  return {
    ascent: font.ascent * scale,
    descent: Math.abs(font.descent) * scale,
    capHeight: (font.capHeight ?? font.ascent) * scale,
    unitsPerEm: font.unitsPerEm,
    sourceTable: 'hhea',
    typoAscFrac,
    winAscFrac,
    useTypoMetrics,
    ...decorationMetrics(font, scale),
  };
}

/**
 * Whether the fontkit module was successfully loaded.
 * Useful for tests to verify the bundler isn't blocking fontkit.
 */
export async function isFontEngineAvailable(): Promise<boolean> {
  try {
    const fk = await _getFontkit();
    return typeof fk.create === 'function';
  } catch {
    return false;
  }
}