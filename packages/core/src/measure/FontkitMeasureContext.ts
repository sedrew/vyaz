/**
 * FontkitMeasureContext.ts — the measurement seam for vendored pretext.
 *
 * `src/vendor/pretext/measurement.js` takes its "canvas" context from
 * `createMeasureContextProxy()` in this module instead of making a canvas 2d
 * context. The proxy forwards to the context installed at the time of each
 * call. pretext uses a small slice of the canvas API — see
 * {@link MeasureContextLike}. It draws nothing, and the context has no
 * `letterSpacing` attribute, so letter spacing stays pretext's own arithmetic.
 *
 * Backends:
 *
 *   - fontkit (the default; installed by `ParagraphLayoutEngine` at module load
 *     via `setMeasureContext(createFontkitMeasureContext(...))`) — measures from
 *     the font tables. Same per-code-point advances and missing-glyph policy as
 *     glyph positioning, so line breaking and positioning agree.
 *   - canvas (`createCanvasMeasureContext`) — pretext's original behaviour, kept
 *     only as a browser-only escape hatch via `setMeasureContext(null)`. It
 *     needs a real `OffscreenCanvas`/`document`; in Node/Bun it now throws
 *     rather than pulling a canvas polyfill.
 *
 * Shaping (kerning, ligatures via `font.layout()`) is a separate, later change.
 * Landing it at the same time would make the snapshot delta unreadable.
 */

import type { FontFace } from './FontEngine.js';
import { MISSING_GLYPH_FACTOR, opticalSizeInstance, codePointAdvance, isDefaultIgnorable } from './FontEngine.js';
import { FontNotFoundError } from './FontNotFoundError.js';
import { shapedWidthFast } from './ShapeTables.js';

// ── Contract ─────────────────────────────────────────────────────────────

/**
 * The slice of `CanvasRenderingContext2D` that pretext actually consumes.
 *
 * `font` must read back what was written (pretext checks that a context took a
 * font string), `fontKerning = 'none'` must turn kerning off (pretext compares
 * the two to find a font's kerning with the space and between kana), and
 * U+2028 must measure as the space glyph (Blink draws it with that glyph, and
 * pretext probes space kerning with it). The ink box is only read for kana and
 * CJK punctuation probes.
 */
export interface MeasureContextLike {
  font: string;
  fontKerning?: string;
  measureText(text: string): MeasuredText;
}

/** What {@link MeasureContextLike.measureText} returns. */
export interface MeasuredText {
  width: number;
  actualBoundingBoxLeft?: number;
  actualBoundingBoxRight?: number;
}

/**
 * Font lookup, structurally satisfied by `FontMetricsProvider`.
 * Kept minimal so this module does not depend on the provider.
 */
export interface FontResolver {
  getFont(family: string, weight?: string, style?: string): FontFace | undefined;
}

// ── Measure profile ─────────────────────────────────────────────────────

/**
 * How widths are computed from the font tables.
 *
 *   - `'advance'` (default) — Σ per-code-point `advanceWidth`. Fast, and
 *     shaping-invariant, but ignores kerning and ligatures, so it drifts from
 *     what a browser paints (up to a few px per word on a kerned Latin font).
 *   - `'shape'` — fontkit `layout()` advance: GPOS kerning + GSUB (`liga`,
 *     `clig`, `calt`, `ccmp`), i.e. browser-default behaviour. Use for the SVG
 *     `browser` preset when on-screen width has to match the layout.
 */
export interface MeasureProfile {
  engine: 'advance' | 'shape';
  /** `'shape'` only — OpenType feature overrides, e.g. `{ liga: false }`. */
  features?: Record<string, boolean>;
  /**
   * `'shape'` only — kerning applies just to text at `fontSize >= kernMinSize`
   * (smaller text is shaped with `kern: false`). Mirrors DrawingML's
   * `<a:rPr kern="1200">` "kerning for fonts N points and above", whose Office
   * default is 12pt.
   */
  kernMinSize?: number;
  /**
   * `'shape'` only — kern only fonts that carry a classic `kern` table. PowerPoint kerns
   * Times New Roman / Arial / Calibri (kern table) but never Roboto / Inter (GPOS only):
   * measured on Roboto at 11, 16, 20, 24 and 72pt, no pair ever kerns.
   */
  kernRequiresTable?: boolean;
  /**
   * Round every glyph advance to a multiple of this many px (PowerPoint lays glyphs
   * out on a 1/8 pt grid: all 266 glyphs of a Roboto / Times New Roman alphabet at
   * 20 and 11pt were exact multiples of 0.125pt, equal to the font advance rounded
   * to nearest). Kerning is added on top, unrounded. Ignored when unset or 0.
   */
  advanceQuantum?: number;
  /**
   * Instance fonts with a free `opsz` axis at the used size, like CSS
   * `font-optical-sizing: auto` (see `opticalSizeInstance`). On unless `false`;
   * `mode: 'office'` turns it off (PowerPoint was never measured doing it).
   */
  opticalSizing?: boolean;
}

let profile: MeasureProfile = { engine: 'advance' };

/** The fields of `p` that change what `measurePx` returns for a given font, as a string. */
function widthKey(p: MeasureProfile): string {
  // `advance` reads none of the shaping fields, so all such profiles share one key.
  if (p.engine !== 'shape') return `a${p.advanceQuantum || 0}`;
  return `s${p.advanceQuantum || 0}|${p.kernMinSize ?? ''}|${p.kernRequiresTable ? 'T' : ''}|${p.features ? JSON.stringify(p.features) : ''}`;
}

let profileKey = profileKeyOf(profile);
function profileKeyOf(p: MeasureProfile): string {
  // optical sizing picks the font instance, which pretext only knows by its `font` string
  return `${widthKey(p)}|${p.opticalSizing === false ? 'N' : ''}\u0001`;
}

/** Keys of frozen profiles — a frozen profile cannot change under its key. */
const frozenProfileKeys = new WeakMap<MeasureProfile, string>();

/** Install the measurement profile used by every fontkit-backed measure path. */
export function setMeasureProfile(next: MeasureProfile): void {
  profile = next;
  const known = frozenProfileKeys.get(next);
  if (known !== undefined) {
    profileKey = known;
  } else if (Object.isFrozen(next) && (next.features === undefined || Object.isFrozen(next.features))) {
    profileKey = profileKeyOf(next);
    frozenProfileKeys.set(next, profileKey);
  } else {
    profileKey = profileKeyOf(next);
  }
}

/**
 * Put back a profile together with the key {@link getMeasureProfileKey} gave
 * for it, without re-deriving the key — for a caller that saved both and ran
 * nothing in between that could have changed the profile object.
 *
 * @internal
 */
export function restoreMeasureProfile(saved: MeasureProfile, savedKey: string): void {
  profile = saved;
  profileKey = savedKey;
}

/**
 * The active profile as a cache-key prefix: two profiles share a key exactly
 * when they measure every text identically. Caches of measured widths (the
 * prepared-line cache, vendored pretext's per-font segment cache) key on it,
 * so switching profile neither cross-feeds widths nor throws the caches away.
 */
export function getMeasureProfileKey(): string {
  return profileKey;
}

/** The active measurement profile. */
export function getMeasureProfile(): MeasureProfile {
  return profile;
}

/** `font` as the active profile measures it at `fontSize` (optical-size instance or itself). */
export function sizedFont(font: FontFace, fontSize: number): FontFace {
  return profile.opticalSizing === false ? font : opticalSizeInstance(font, fontSize);
}

// ── Active context ───────────────────────────────────────────────────────

let active: MeasureContextLike | null = null;
let canvasFallback: MeasureContextLike | null = null;

/**
 * Install the measure context pretext will use.
 *
 * Pass `null` to fall back to canvas. Takes effect on the next measurement —
 * unlike upstream, nothing is latched, so this is safe to flip in tests.
 */
export function setMeasureContext(ctx: MeasureContextLike | null): void {
  active = ctx;
}

/** The currently installed context, or `null` when on the canvas fallback. */
export function getInstalledMeasureContext(): MeasureContextLike | null {
  return active;
}

/**
 * Called by vendored pretext on every measurement.
 *
 * Resolution is lazy and per-call rather than latched at module init, so there
 * is no installation order to get wrong and no window in which a worker thread
 * measures through the wrong backend.
 */
export function getMeasureContext(): MeasureContextLike {
  if (active !== null) return active;
  if (canvasFallback === null) canvasFallback = createCanvasMeasureContext();
  return canvasFallback;
}

/**
 * The context vendored pretext measures through: every member forwards to
 * {@link getMeasureContext} at the time of the call. pretext keeps the object
 * it makes for good, so a later `setMeasureContext()` still takes effect.
 *
 * `fontKerning` and `textRendering` are kept per proxy (pretext makes a second
 * context for whole-run probes) and applied around each measurement.
 */
export function createMeasureContextProxy(): MeasureContextLike & { lang?: string; textRendering?: string } {
  let fontKerning = 'auto';
  return {
    lang: undefined,
    textRendering: 'auto',
    get font(): string {
      return getMeasureContext().font;
    },
    set font(spec: string) {
      getMeasureContext().font = spec;
    },
    get fontKerning(): string {
      return fontKerning;
    },
    set fontKerning(value: string) {
      fontKerning = value;
    },
    measureText(text: string): MeasuredText {
      const ctx = getMeasureContext();
      if (fontKerning === 'auto') return ctx.measureText(text);
      const before = ctx.fontKerning;
      ctx.fontKerning = fontKerning;
      try {
        return ctx.measureText(text);
      } finally {
        ctx.fontKerning = before;
      }
    },
  };
}

// ── Canvas backend (upstream behaviour) ──────────────────────────────────

/**
 * Reproduces pretext's original `getMeasureContext()`. Browser-only: needs a
 * real `OffscreenCanvas` or `document`. Only reached after an explicit
 * `setMeasureContext(null)`; the fontkit backend is the default everywhere.
 */
export function createCanvasMeasureContext(): MeasureContextLike {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(1, 1).getContext('2d') as unknown as MeasureContextLike;
  }
  if (typeof document !== 'undefined') {
    return document.createElement('canvas').getContext('2d') as unknown as MeasureContextLike;
  }
  throw new Error(
    'setMeasureContext(null) needs a browser canvas. In Node/Bun the fontkit ' +
    'backend is the only measurement path — do not clear it.',
  );
}

// ── CSS font shorthand ───────────────────────────────────────────────────

/** Parsed form of the `font` strings pretext is handed. */
interface ParsedFont {
  families: string[];
  weight: string;
  style: string;
  size: number;
}

const FONT_STYLES = new Set(['italic', 'oblique']);

/**
 * Parse the shorthand `ParagraphCompiler.makeFontToken` produces
 * (`"italic 700 18px Segoe UI"`), and the plainer forms pretext's own API
 * documents (`"16px Inter"`).
 *
 * Everything after the `<size>px` token is the family list — that is where the
 * shorthand puts it, and unlike the size and weight it may contain spaces.
 */
function parseFont(spec: string): ParsedFont | null {
  const px = /(\d+(?:\.\d+)?)px\s+(.+)$/.exec(spec);
  if (!px) return null;

  const size = Number.parseFloat(px[1]);
  const families = parseFamilyList(px[2]);
  if (families.length === 0) return null;

  let weight = 'normal';
  let style = 'normal';
  for (const token of spec.slice(0, px.index).trim().split(/\s+/)) {
    const lower = token.toLowerCase();
    if (FONT_STYLES.has(lower)) style = 'italic';
    else if (lower === 'bold' || /^\d{3}$/.test(lower)) weight = lower;
  }

  return { families, weight, style, size };
}

/**
 * Split a CSS family list on the commas outside quotes. A fully quoted entry
 * (`"Odd 'Name'"`, `'Segoe UI'`) is unquoted and unescaped; a bare one is
 * kept as written — a quote *inside* a bare name (`Odd 'Name'`) is part of the
 * name, not a delimiter.
 */
function parseFamilyList(list: string): string[] {
  const out: string[] = [];
  let i = 0;
  const n = list.length;
  while (i < n) {
    while (i < n && /\s/.test(list[i])) i++;
    if (i >= n) break;
    const q = list[i];
    let name: string | null = null;
    if (q === '"' || q === "'") {
      // a quoted string, then only whitespace up to the next comma / end
      let j = i + 1;
      let buf = '';
      while (j < n && list[j] !== q) {
        if (list[j] === '\\' && j + 1 < n) j++;
        buf += list[j++];
      }
      let k = j + 1;
      while (k < n && /\s/.test(list[k])) k++;
      if (j < n && (k >= n || list[k] === ',')) {
        name = buf;
        i = k + 1;
      }
    }
    if (name === null) {
      // bare name: up to the next comma
      let j = list.indexOf(',', i);
      if (j < 0) j = n;
      name = list.slice(i, j).trim();
      i = j + 1;
    }
    if (name.length > 0) out.push(name);
  }
  return out;
}

// ── fontkit backend ──────────────────────────────────────────────────────

/** Resolved font plus the units-per-em scale for the requested size. */
interface MeasureState {
  raw: unknown;
  scale: number;
  size: number;
  /** The profile's optical sizing when this state was resolved. */
  opticalSizing: boolean;
}

const kernTableCache = new WeakMap<object, boolean>();
/** Whether the font carries a classic OpenType/TrueType `kern` table. */
function hasKernTable(raw: any): boolean {
  let v = kernTableCache.get(raw);
  if (v === undefined) {
    v = !!raw?.directory?.tables?.kern;
    kernTableCache.set(raw, v);
  }
  return v;
}

// Shaped widths, font → (profile, size) → text → px. Line breaking and
// positioning measure the same words over and over — within a document and
// across `layoutTextFrame()` calls — and each miss is a full fontkit `layout()`.
const SHAPE_CACHE_MAX_ENTRIES = 200_000;
/** Longer strings are rarely measured twice and would make for heavy keys. */
const SHAPE_CACHE_MAX_TEXT = 256;
// font → profile key → size → scale → text → px. Sizes and scales key their
// maps as numbers (Map's SameValueZero matches the old `${size}|${scale}`
// string key, -0 / NaN included) — no number-to-string per lookup.
let shapeCache = new WeakMap<object, Map<string, Map<number, Map<number, Map<string, number>>>>>();
let shapeCacheSize = 0;
const widthKeys = new WeakMap<MeasureProfile, string>();
// The last two (font, scale, size, profile) looked up: consecutive calls mostly
// repeat one, and pretext alternates a kerned and an unkerned profile when it
// probes kerning with the space.
let lastRaw: unknown = null;
let lastScale = 0;
let lastSize = 0;
let lastProf: MeasureProfile | null = null;
let lastWidths: Map<string, number> | null = null;
let prevRaw: unknown = null;
let prevScale = 0;
let prevSize = 0;
let prevProf: MeasureProfile | null = null;
let prevWidths: Map<string, number> | null = null;

function shapeWidths(raw: object, scale: number, fontSize: number, prof: MeasureProfile): Map<string, number> {
  if (lastWidths !== null && raw === lastRaw && scale === lastScale && fontSize === lastSize && prof === lastProf) {
    return lastWidths;
  }
  let widths: Map<string, number> | undefined;
  if (prevWidths !== null && raw === prevRaw && scale === prevScale && fontSize === prevSize && prof === prevProf) {
    widths = prevWidths;
  } else {
    let byProfile = shapeCache.get(raw);
    if (byProfile === undefined) {
      byProfile = new Map();
      shapeCache.set(raw, byProfile);
    }
    let pk = widthKeys.get(prof);
    if (pk === undefined) {
      pk = widthKey(prof);
      widthKeys.set(prof, pk);
    }
    let bySize = byProfile.get(pk);
    if (bySize === undefined) {
      bySize = new Map();
      byProfile.set(pk, bySize);
    }
    let byScale = bySize.get(fontSize);
    if (byScale === undefined) {
      byScale = new Map();
      bySize.set(fontSize, byScale);
    }
    widths = byScale.get(scale);
    if (widths === undefined) {
      widths = new Map();
      byScale.set(scale, widths);
    }
  }
  prevRaw = lastRaw;
  prevScale = lastScale;
  prevSize = lastSize;
  prevProf = lastProf;
  prevWidths = lastWidths;
  lastRaw = raw;
  lastScale = scale;
  lastSize = fontSize;
  lastProf = prof;
  lastWidths = widths;
  return widths;
}

/** Drop every cached shaped width (they are also dropped wholesale past a size bound). */
export function clearMeasureCache(): void {
  shapeCache = new WeakMap();
  shapeCacheSize = 0;
  unitsYoung = new WeakMap();
  unitsOld = new WeakMap();
  unitsYoungSize = 0;
  lastRaw = lastProf = lastWidths = null;
  prevRaw = prevProf = prevWidths = null;
}

/**
 * Pixel width of `text` under `profile`. Shared by the pretext measure context
 * and `ParagraphLayoutEngine`'s fragment measurement so line breaking and
 * positioning never disagree.
 *
 *   - `advance` — Σ per-code-point `advanceWidth`, surrogate-aware, with the
 *     `MISSING_GLYPH_FACTOR · fontSize` estimate for absent glyphs.
 *   - `shape`   — fontkit `layout()` advance (kerning + ligatures). Missing
 *     glyphs there fall back to the same per-code-point estimate for the
 *     stretch that produced no advance, so the two profiles agree on
 *     un-shapeable text.
 */
export function measurePx(
  raw: any,
  scale: number,
  fontSize: number,
  text: string,
  prof: MeasureProfile = profile,
): number {
  if (!text) return 0;
  // The advance sum is a table lookup per code point; only `layout()` is worth a cache.
  if (prof.engine !== 'shape' || text.length > SHAPE_CACHE_MAX_TEXT) {
    return computePx(raw, scale, fontSize, text, prof);
  }
  const widths = shapeWidths(raw, scale, fontSize, prof);
  let px = widths.get(text);
  if (px === undefined) {
    px = computePx(raw, scale, fontSize, text, prof);
    if (++shapeCacheSize > SHAPE_CACHE_MAX_ENTRIES) {
      // drop the pixel widths only: the font-unit runs are bounded on their own
      shapeCache = new WeakMap();
      shapeCacheSize = 0;
      lastRaw = lastProf = lastWidths = null;
      prevRaw = prevProf = prevWidths = null;
      shapeWidths(raw, scale, fontSize, prof).set(text, px);
      shapeCacheSize = 1;
    } else {
      widths.set(text, px);
    }
  }
  return px;
}

// Shaped glyph runs in font units, font → (features, kern on/off) → text →
// [base₀, shaped₀, base₁, shaped₁, …] (base NaN for a `.notdef`), or a marker
// that the run told nothing (every glyph `.notdef`, or the shaper threw).
// `layout()` takes no size: one run serves every size and advance grid, so an
// autofit candidate or a new run size re-sums cached advances instead of
// re-shaping. The pixel sum below is the same arithmetic, in the same order, on
// the same numbers as summing straight off the fresh run.
type Units = Float64Array | Int32Array;
const UNSHAPED: Float64Array = new Float64Array(0);
/** `.notdef` marker in an integer run (no glyph advances that far below zero). */
const NOTDEF_I32 = -0x80000000;
/**
 * Two generations of at most this many runs each: a full young generation
 * retires the old one (no cliff where every run is dropped at once).
 */
const SHAPE_UNITS_GENERATION = 50_000;
let unitsYoung = new WeakMap<object, Map<string, Map<string, Units>>>();
let unitsOld = new WeakMap<object, Map<string, Map<string, Units>>>();
let unitsYoungSize = 0;
/** Per profile: [feature key, feature key with kerning off]. */
const featureKeys = new WeakMap<MeasureProfile, [string, string]>();

function featureKeyOf(prof: MeasureProfile, noKern: boolean): string {
  let k = featureKeys.get(prof);
  if (k === undefined) {
    const base = prof.features ? JSON.stringify(prof.features) : '';
    k = [base, base + '\u0001nk'];
    featureKeys.set(prof, k);
  }
  return noKern ? k[1] : k[0];
}

function runsOf(gen: WeakMap<object, Map<string, Map<string, Units>>>, raw: object, fk: string): Map<string, Units> {
  let byFeatures = gen.get(raw);
  if (byFeatures === undefined) {
    byFeatures = new Map();
    gen.set(raw, byFeatures);
  }
  let runs = byFeatures.get(fk);
  if (runs === undefined) {
    runs = new Map();
    byFeatures.set(fk, runs);
  }
  return runs;
}

/** Whether a font-unit run for `text` is cached in either generation. */
function hasShapedUnits(raw: object, text: string, fk: string): boolean {
  return unitsYoung.get(raw)?.get(fk)?.has(text) === true || unitsOld.get(raw)?.get(fk)?.has(text) === true;
}

function shapedUnits(raw: any, text: string, noKern: boolean, prof: MeasureProfile): Units {
  const fk = featureKeyOf(prof, noKern);
  let runs = runsOf(unitsYoung, raw, fk);
  let units = runs.get(text);
  if (units !== undefined) return units;
  units = unitsOld.get(raw)?.get(fk)?.get(text);
  if (units === undefined) units = shapeToUnits(raw, text, noKern ? { ...prof.features, kern: false } : prof.features);
  if (text.length <= SHAPE_CACHE_MAX_TEXT) {
    if (unitsYoungSize >= SHAPE_UNITS_GENERATION) {
      unitsOld = unitsYoung;
      unitsYoung = new WeakMap();
      unitsYoungSize = 0;
      runs = runsOf(unitsYoung, raw, fk);
    }
    runs.set(text, units);
    unitsYoungSize++;
  }
  return units;
}

function shapeToUnits(raw: any, text: string, features: Record<string, boolean> | undefined): Units {
  const stripped = stripUnmappedIgnorables(raw, text);
  if (stripped) text = stripped.text;
  try {
    // A copy: fontkit writes every feature of its plan into the object it is
    // handed (and `kern: true` when positioning), which would then enable them
    // run-wide — `frac` / `numr` / `dnom` included — on the next run shaped
    // with the same profile object.
    const run = raw.layout(text, features ? { ...features } : undefined);
    const glyphs = run.glyphs;
    const positions = run.positions ?? [];
    // layout() maps missing code points to .notdef (glyph id 0). If every
    // shaped glyph is .notdef the run told us nothing — the caller falls
    // through to the per-code-point estimate rather than trusting a box width.
    if (!(glyphs.length > 0 && glyphs.some((g: any) => g.id !== 0))) return UNSHAPED;
    const out = new Float64Array(glyphs.length * 2);
    let integral = true;
    for (let i = 0; i < glyphs.length; i++) {
      if (glyphs[i].id === 0) {
        out[2 * i] = NaN;
        continue;
      }
      const base = glyphs[i].advanceWidth ?? 0;
      const shaped = positions[i]?.xAdvance ?? base;
      out[2 * i] = base;
      out[2 * i + 1] = shaped;
      if (integral && !(isInt32(base) && isInt32(shaped))) integral = false;
    }
    if (!integral) return out;
    // A static font's advances and kerning are whole font units: half the memory.
    const packed = new Int32Array(out.length);
    for (let i = 0; i < out.length; i += 2) {
      if (out[i] !== out[i]) {
        packed[i] = NOTDEF_I32;
      } else {
        packed[i] = out[i];
        packed[i + 1] = out[i + 1];
      }
    }
    return packed;
  } catch {
    // Complex-script shaper threw — fall back to the advance sum.
    return UNSHAPED;
  }
}

/**
 * `text` without the default-ignorable code points (bidi controls, ZWJ, …)
 * that `raw` has no glyph for, and each kept UTF-16 unit's index in `text`;
 * `null` when there are none. Shaping goes on the stripped text: fontkit
 * would turn each into a `.notdef` measured at the missing-glyph estimate,
 * where a browser paints nothing (HarfBuzz skips them). The `.notdef`
 * glyph's `codePoints` can't tell them apart instead — fontkit caches one
 * glyph object per id, carrying the code points of its first use.
 */
function stripUnmappedIgnorables(raw: any, text: string): { text: string; index: number[] } | null {
  let first = -1;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i)!;
    if (isDefaultIgnorable(cp) && !raw.hasGlyphForCodePoint(cp)) { first = i; break; }
    if (cp > 0xffff) i++;
  }
  if (first < 0) return null;
  let out = '';
  const index: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i)!;
    const units = cp > 0xffff ? 2 : 1;
    if (!(i >= first && isDefaultIgnorable(cp) && !raw.hasGlyphForCodePoint(cp))) {
      out += text.slice(i, i + units);
      for (let k = 0; k < units; k++) index.push(i + k);
    }
    i += units - 1;
  }
  return { text: out, index };
}

/** An integer that round-trips through Int32 exactly and is not the `.notdef` marker (-0 excluded). */
function isInt32(v: number): boolean {
  return (v | 0) === v && v !== NOTDEF_I32 && !Object.is(v, -0);
}

/** Σ px of a run in font units — see {@link computePx}; Float64 runs mark `.notdef` with NaN. */
function sumUnitsF64(units: Float64Array, scale: number, fontSize: number, q: number): number {
  let px = 0;
  for (let i = 0; i < units.length; i += 2) {
    const base = units[i];
    // A missing code point (.notdef, glyph 0) gets the same estimate as in
    // the per-code-point sum, not the .notdef box advance — or a text with
    // one measures differently whole and in pieces (pretext reads that
    // difference as kerning with the space).
    if (base !== base) {
      px += fontSize * MISSING_GLYPH_FACTOR;
      continue;
    }
    const shaped = units[i + 1];
    // grid-snapped base advance + unrounded kerning (xAdvance − advanceWidth)
    px += q ? Math.round((base * scale) / q) * q + (shaped - base) * scale : shaped * scale;
  }
  return px;
}

/** {@link sumUnitsF64} for a run packed as Int32 (`.notdef` = NOTDEF_I32). */
function sumUnitsI32(units: Int32Array, scale: number, fontSize: number, q: number): number {
  let px = 0;
  for (let i = 0; i < units.length; i += 2) {
    const base = units[i];
    if (base === NOTDEF_I32) {
      px += fontSize * MISSING_GLYPH_FACTOR;
      continue;
    }
    const shaped = units[i + 1];
    px += q ? Math.round((base * scale) / q) * q + (shaped - base) * scale : shaped * scale;
  }
  return px;
}

function computePx(raw: any, scale: number, fontSize: number, text: string, prof: MeasureProfile): number {
  const q = prof.advanceQuantum ? prof.advanceQuantum : 0;

  if (prof.engine === 'shape') {
    const noKern =
      (prof.kernMinSize !== undefined && fontSize < prof.kernMinSize) ||
      (prof.kernRequiresTable === true && !hasKernTable(raw));
    // A run not shaped yet: the precompiled shortcut (ShapeTables.ts) when no
    // GSUB and only pair kerning can touch it — the same sum, bit for bit, with
    // no `layout()` call. Anything else is shaped once and cached in font units.
    const fk = featureKeyOf(prof, noKern);
    if (!hasShapedUnits(raw, text, fk)) {
      let fast: number;
      try {
        fast = shapedWidthFast(raw, scale, q, text, fk, prof.features, noKern);
      } catch {
        // a pair table restructure cannot decode: fontkit's layout() throws on
        // it too and the path below falls back to the advance sum
        fast = NaN;
      }
      if (fast === fast) return fast;
    }
    const units = shapedUnits(raw, text, noKern, prof);
    if (units !== UNSHAPED) {
      return units instanceof Int32Array ? sumUnitsI32(units, scale, fontSize, q) : sumUnitsF64(units, scale, fontSize, q);
    }
  }

  let width = 0;
  for (let i = 0; i < text.length; i++) {
    const cp = text.codePointAt(i)!;
    // `glyphForCodePoint` never returns null — an unmapped code point yields
    // `.notdef`, whose box advance is not what a browser fallback paints.
    const advance = codePointAdvance(raw, cp);
    width += advance != null ? (q ? Math.round((advance * scale) / q) * q : advance * scale) : fontSize * MISSING_GLYPH_FACTOR;
    if (cp > 0xffff) i++;
  }
  return width;
}

/**
 * Per-UTF-16-unit advances (px) of `text` under a `'shape'` profile, summing
 * to exactly what {@link measurePx} measures: each shaped glyph gets its
 * grid-snapped base advance plus its kerning delta (the same formula as the
 * width sum), and a glyph covering several code points (a ligature) splits
 * its advance among them in proportion to their own advances. A
 * low-surrogate slot is 0, as in the per-code-point array.
 *
 * Returns `null` for an `'advance'` profile, or when the shaped glyphs cannot
 * be mapped back to `text` in order (reordering scripts, a throwing shaper) —
 * the caller then keeps the per-code-point advances.
 */
export function shapedCharAdvances(
  raw: any,
  scale: number,
  fontSize: number,
  text: string,
  prof: MeasureProfile = profile,
): Float32Array | null {
  if (prof.engine !== 'shape' || !text) return null;
  const stripped = stripUnmappedIgnorables(raw, text);
  if (stripped) {
    // shape without them; they keep a zero advance in their own slots
    const inner = stripped.text ? shapedCharAdvances(raw, scale, fontSize, stripped.text, prof) : new Float32Array(0);
    if (!inner) return null;
    const full = new Float32Array(text.length);
    for (let j = 0; j < inner.length; j++) full[stripped.index[j]] = inner[j];
    return full;
  }
  const q = prof.advanceQuantum ? prof.advanceQuantum : 0;
  const noKern =
    (prof.kernMinSize !== undefined && fontSize < prof.kernMinSize) ||
    (prof.kernRequiresTable === true && !hasKernTable(raw));
  const features = noKern ? { ...prof.features, kern: false } : prof.features;
  let run: any;
  try {
    run = raw.layout(text, features ? { ...features } : undefined);
  } catch {
    return null;
  }
  const glyphs = run.glyphs ?? [];
  const positions = run.positions ?? [];
  if (!(glyphs.length > 0 && glyphs.some((g: any) => g.id !== 0))) return null;
  const own = (cp: number): number => {
    const a = codePointAdvance(raw, cp);
    return a != null ? (q ? Math.round((a * scale) / q) * q : a * scale) : fontSize * MISSING_GLYPH_FACTOR;
  };
  const out = new Float32Array(text.length);
  let idx = 0;
  let last = -1;
  for (let g = 0; g < glyphs.length; g++) {
    const glyph = glyphs[g];
    let target: number;
    if (glyph.id === 0) {
      target = fontSize * MISSING_GLYPH_FACTOR;
    } else {
      const base = glyph.advanceWidth ?? 0;
      const shaped = positions[g]?.xAdvance ?? base;
      target = q ? Math.round((base * scale) / q) * q + (shaped - base) * scale : shaped * scale;
    }
    const cps: number[] = glyph.codePoints ?? [];
    if (cps.length === 0) {
      // a glyph that covers no code point: its advance goes to the previous slot
      if (last < 0) return null;
      out[last] += target;
      continue;
    }
    if (cps.length === 1) {
      if (idx >= text.length || text.codePointAt(idx) !== cps[0]) return null;
      out[idx] = target;
      last = idx;
      idx += cps[0] > 0xffff ? 2 : 1;
      continue;
    }
    // A ligature: its code points share the glyph's advance in proportion to
    // their own advances (no single letter is squeezed by the whole delta).
    const slots: number[] = [];
    let ownSum = 0;
    for (let k = 0; k < cps.length; k++) {
      if (idx >= text.length || text.codePointAt(idx) !== cps[k]) return null;
      slots.push(idx);
      out[idx] = glyph.id === 0 ? 0 : own(cps[k]);
      ownSum += out[idx];
      idx += cps[k] > 0xffff ? 2 : 1;
    }
    if (glyph.id === 0 || ownSum <= 0) {
      for (const sl of slots) out[sl] = 0;
      out[slots[0]] = target;
    } else {
      let given = 0;
      for (let k = 0; k < slots.length - 1; k++) {
        out[slots[k]] = (out[slots[k]] * target) / ownSum;
        given += out[slots[k]];
      }
      out[slots[slots.length - 1]] = target - given;
    }
    last = slots[slots.length - 1];
  }
  return idx === text.length ? out : null;
}

/** CSS generic family keywords — pretext probes `16px serif` / `16px monospace` itself. */
const GENERIC_FAMILIES = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui']);

/** `p` with kerning off (`fontKerning = 'none'`), one object per profile so width caches hit. */
const unkernedProfiles = new WeakMap<MeasureProfile, MeasureProfile>();
function unkerned(p: MeasureProfile): MeasureProfile {
  // `advance` never kerns
  if (p.engine !== 'shape') return p;
  let q = unkernedProfiles.get(p);
  if (q === undefined) {
    q = { ...p, features: { ...p.features, kern: false } };
    unkernedProfiles.set(p, q);
  }
  return q;
}

/**
 * Build a measure context backed by the font tables.
 *
 * @param resolver - font lookup, normally the shared `fontMetricsProvider`
 */
export function createFontkitMeasureContext(resolver: FontResolver): MeasureContextLike {
  // Keyed by the raw `font` string: pretext re-assigns the same handful of
  // shorthands thousands of times per document.
  const states = new Map<string, MeasureState | null>();
  let spec = '';
  let state: MeasureState | null = null;

  function resolve(nextSpec: string): MeasureState | null {
    const key = (profile.opticalSizing === false ? '0' : '1') + nextSpec;
    const cached = states.get(key);
    if (cached !== undefined) return cached;

    const parsed = parseFont(nextSpec);
    if (parsed === null) return null;

    let font: FontFace | undefined;
    for (const family of parsed.families) {
      font = resolver.getFont(family, parsed.weight, parsed.style);
      if (font !== undefined) break;
    }
    if (font === undefined) {
      // pretext's own probes (`1px serif`, `16px monospace`) name only generic
      // families; vyaz never lays text out in one, so they measure nothing.
      if (parsed.families.every((f) => GENERIC_FAMILIES.has(f.toLowerCase()))) {
        states.set(key, null);
        return null;
      }
      throw new FontNotFoundError(parsed.families[0], parsed.weight, parsed.style);
    }

    font = sizedFont(font, parsed.size);
    const next: MeasureState = {
      raw: font._raw,
      scale: parsed.size / font.unitsPerEm,
      size: parsed.size,
      opticalSizing: profile.opticalSizing !== false,
    };
    states.set(key, next);
    return next;
  }

  return {
    fontKerning: 'auto',

    get font(): string {
      return spec;
    },
    set font(nextSpec: string) {
      if (nextSpec === spec) return;
      spec = nextSpec;
      state = resolve(nextSpec);
    },

    measureText(text: string): MeasuredText {
      if (state === null || text.length === 0) return { width: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 };
      // the profile may have switched optical sizing since this font was resolved
      if (state.opticalSizing !== (profile.opticalSizing !== false)) state = resolve(spec);
      if (state === null) return { width: 0, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 0 };
      // Blink draws U+2028 with the space glyph; pretext probes kerning with the space through it
      const measured = text.includes(' ') ? text.replaceAll(' ', ' ') : text;
      const prof = this.fontKerning === 'none' ? unkerned(profile) : profile;
      const width = measurePx(state.raw, state.scale, state.size, measured, prof);
      // No ink box from the advance tables: report the advance box.
      return { width, actualBoundingBoxLeft: 0, actualBoundingBoxRight: width };
    },
  };
}
