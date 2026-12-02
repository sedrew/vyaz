/**
 * ParagraphLayoutEngine.ts — main orchestrator.
 *
 * Pipeline:
 *   Paragraph
 *   → compile (ParagraphCompiler)
 *   → prepareRichInline (pretext)
 *   → walkRichInlineLineRanges + materializeRichInlineLineRange (pretext)
 *   → positionLines (PositioningEngine)
 *
 * Line-box invariant checks live in `@vyaz/core/debug` (assertLineInvariants);
 * they are not run on the layout hot path.
 *
 * Supports autofit via AutoFitEngine.findScale.
 * Caches PreparedRichInline per paragraph key (Parley LayoutContext pattern).
 */

import type { Paragraph, ListStyle } from '../types/Document.js';
import type { FontMetrics } from '../types/FontTypes.js';
import type { IFontMetricsProvider } from '../types/FontTypes.js';
import type { ParagraphLayoutResult, Span } from '../types/LayoutTypes.js';

type NotdefRange = NonNullable<Span['notdefRanges']>[number];
import { compileParagraph, preservesSpaces, sourceTextOf } from '../compile/ParagraphCompiler.js';
import type { PreparedRichInlineItem } from '../compile/ParagraphCompiler.js';
import { fontMetricsProvider, MISSING_GLYPH_FACTOR } from '../measure/FontMetricsProvider.js';
import { FontNotFoundError } from '../measure/FontNotFoundError.js';
import { codePointAdvance, type FontFace } from '../measure/FontEngine.js';
import { createFontkitMeasureContext, setMeasureContext, getMeasureProfile, getMeasureProfileKey, measurePx, sizedFont } from '../measure/FontkitMeasureContext.js';
import { positionLines, resolveListMarker, paragraphLineIndents, type PositionExtras, type PieceCache } from './PositioningEngine.js';
import { assignSourceIndices } from '../utils/sourceIndex.js';
import { resolveFontFamily, type OnMissingFont } from './resolve-font.js';
import type { LayoutWarning } from '../types/LayoutTypes.js';

// Vendored pretext — see src/vendor/pretext/VENDOR.json and
// scripts/vendor-pretext.ts. The vendored copy routes text measurement through
// src/measure/FontkitMeasureContext.ts instead of a global canvas context.
import { prepareRichInline, materializeRichInlineLineRange, layoutNextRichInlineLineRange, type PreparedRichInline, type RichInlineBox, type RichInlineCursor, type RichInlineItem, type RichInlineOptions } from '../vendor/pretext/rich-inline.js';

// ── Text measurement backend ──────────────────────────────────────────────
//
// Line breaking (pretext) and glyph positioning (computeGlyphAdvances, below)
// now read widths from the same fontkit tables. They used to disagree: pretext
// measured through @napi-rs/canvas while positioning measured through fontkit,
// so lines broke on one set of numbers and were laid out on another.
//
// Escape hatch: `setMeasureContext(null)` puts line breaking back on canvas.
setMeasureContext(createFontkitMeasureContext(fontMetricsProvider));
// Pretext caches segment widths per `font` string; the vendored copy prefixes
// that key with `getMeasureProfileKey()`, so `shape` and `advance` layouts
// never cross-feed and a profile switch keeps both sets of widths.

// ── Cache key builder ─────────────────────────────────────────────────────

function glyphCacheKey(
  text: string,
  fontSize: number,
  fontFamily?: string,
  fontWeight?: string,
  fontStyle?: string,
): string {
  return `${fontSize}_${fontFamily || ''}_${fontWeight || ''}_${fontStyle || ''}_${text}`;
}

// ── Helpers ─────────────────────────────────────────────────────────────

/**
 * Σ of the per-code-point advances {@link ParagraphLayoutEngine.computeGlyphAdvances}
 * would store — each rounded to Float32 as the array would hold it, summed in
 * the same order — with no array.
 */
function sumAdvancesF32(raw: any, scale: number, fontSize: number, q: number, text: string): number {
  let total = 0;
  for (let i = 0; i < text.length; i++) {
    const codePoint = text.codePointAt(i)!;
    const advance = codePointAdvance(raw, codePoint);
    total += Math.fround(advance != null ? (q ? Math.round((advance * scale) / q) * q : advance * scale) : fontSize * MISSING_GLYPH_FACTOR);
    if (codePoint > 0xffff) i++;
  }
  return total;
}

/**
 * Synthetic FontMetrics for an inline-box item, derived from its widget's own
 * `height` (+ `baselineOffset`) instead of any font table — an inline-box has
 * no glyphs, so the carrier run's font metrics say nothing about how tall it
 * actually is. Without this, the line box (and the paragraph flow after it)
 * used the *text* line height regardless of the widget's real size — invisible
 * for small icons, but a wide/tall widget (e.g. a rendered <table>) would
 * overlap the following content.
 *
 * Geometry matches CanvasRenderer's placement (`iwY = baselineY - height +
 * baselineOffset`): `baselineOffset` 0 sits the whole box above the baseline
 * (ascent = height, descent = 0), like a normal inline image.
 */
function inlineWidgetMetrics(
  iw: NonNullable<PreparedRichInlineItem['metadata']['inlineWidget']>,
  fontSize: number,
): FontMetrics {
  const bo = iw.baselineOffset ?? 0;
  const ascent = Math.max(0, iw.height - bo);
  const descent = Math.max(0, bo);
  return { ascent, descent, capHeight: ascent, unitsPerEm: fontSize || 1, sourceTable: 'fallback' };
}

/** Get FontMetrics for a PreparedRichInlineItem */
function getFontMetricsForItem(item: PreparedRichInlineItem, mode?: 'browser' | 'office'): FontMetrics {
  if (item.metadata.inlineWidget) {
    return inlineWidgetMetrics(item.metadata.inlineWidget, item.metadata.effectiveFontSize);
  }
  return fontMetricsProvider.getMetrics(
    item.metadata.style.fontFamily,
    item.metadata.effectiveFontSize,
    String(item.metadata.style.fontWeight || 400),
    item.metadata.style.fontStyle || 'normal',
    mode,
  );
}

// ── ParagraphLayoutEngine ─────────────────────────────────────────────

/**
 * Per prepared paragraph, the piece widths positioning measured for its
 * fragments (see `positionLines`). A prepared paragraph fixes the text, fonts
 * and measure profile those widths came from; a font registration could still
 * change them, so the map is dropped when the provider's registry changes.
 */
const pieceCaches = new WeakMap<PreparedRichInline, { generation: number; map: PieceCache }>();
function pieceCacheOf(prepared: PreparedRichInline): PieceCache {
  const generation = fontMetricsProvider.registryGeneration;
  let c = pieceCaches.get(prepared);
  // a paragraph re-wrapped at very many widths starts over rather than grow without bound
  if (c === undefined || c.generation !== generation || c.map.size > 2048) {
    c = { generation, map: new Map() };
    pieceCaches.set(prepared, c);
  }
  return c.map;
}

type PreparedLevels = Map<string, Map<string, Map<string, Map<string, PreparedRichInline>>>>;

/** `mode|overflowWrap|flags` strings, built once per distinct combination. */
const optionKeys = new Map<string, string[]>();

/**
 * The part of the prepared-cache key that is not the items: the layout mode
 * (it picks super/subscript sizes, already in the items' font tokens, but kept
 * apart as before) and {@link richInlineOptions} — exactly the options
 * `prepareRichInline` is handed (`overflowWrap` defaulted to `'normal'` as there).
 */
function preparedOptionsKey(paragraph: Paragraph, mode: string): string {
  const st = paragraph.style;
  const ow = st.overflowWrap ?? 'normal';
  let byFlags = optionKeys.get(ow);
  if (byFlags === undefined) {
    byFlags = [];
    optionKeys.set(ow, byFlags);
  }
  const idx = (mode === 'office' ? 8 : mode === 'browser' ? 0 : 16)
    | (preservesSpaces(st.whiteSpace) ? 4 : 0) | (st.hyphenBreak === false ? 2 : 0) | (st.wordBreak === 'keep-all' ? 1 : 0);
  let k = idx < 16 ? byFlags[idx] : undefined;
  if (k === undefined) {
    k = `${mode}|${ow}|${idx & 4 ? 'P' : ''}${idx & 2 ? 'H' : ''}${idx & 1 ? 'K' : ''}`;
    if (idx < 16) byFlags[idx] = k;
  }
  return k;
}

// Output of `preparedKeyOf` (two strings, no tuple allocation per call).
let keyHead = '';
let keyTail = '';

/**
 * The item part of the prepared-cache key, from the compiled items — exactly
 * what {@link toPretextItems} hands `prepareRichInline` (a box's width; a text
 * item's text, font token and letter spacing), so it covers everything prepare
 * reads (text after text-transform, family / weight / style / size after
 * super- or subscript and font fallback). Style that only affects positioning
 * or painting — colour, alignment, line-height, spacing, decoration — stays out,
 * so an editor re-layout after a colour change still hits the cache.
 *
 * One text item, the common case, keys as (font token [+ spacing], text) with
 * no concatenation of the text; anything else as ('', every item serialised).
 */
function preparedKeyOf(items: PreparedRichInlineItem[]): void {
  if (items.length === 1 && !items[0].metadata.inlineWidget) {
    const it = items[0];
    keyHead = it.letterSpacing === undefined ? it.font : it.font + '\u0000' + it.letterSpacing;
    keyTail = it.text;
    return;
  }
  const S = '\u0000';
  let k = '';
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const iw = it.metadata.inlineWidget;
    k += iw ? 'B' + iw.width + S : 'T' + it.text + S + it.font + S + (it.letterSpacing ?? '') + S;
  }
  keyHead = '';
  keyTail = k;
}

/**
 * The paragraph-level line-breaking options for `prepareRichInline`.
 *
 * `pre` / `pre-wrap` keep spaces (CSS `white-space: pre-wrap`; `pre` never
 * wraps at all, see `layout`). `overflowWrap` defaults to CSS `'normal'`: a
 * word wider than the line overflows rather than being cut between graphemes.
 * Of `wordBreak`, only `keep-all` is supported.
 */
function richInlineOptions(paragraph: Paragraph): RichInlineOptions {
  const st = paragraph.style;
  return {
    whiteSpace: preservesSpaces(st.whiteSpace) ? 'pre-wrap' : 'normal',
    overflowWrap: st.overflowWrap ?? 'normal',
    ...(st.hyphenBreak === false ? { hyphenBreak: false } : {}),
    ...(st.wordBreak === 'keep-all' ? { wordBreak: 'keep-all' as const } : {}),
  };
}

/** Compiled items as pretext takes them: an inline-box run is a box of its widget's width. */
function toPretextItems(items: PreparedRichInlineItem[]): Array<RichInlineItem | RichInlineBox> {
  return items.map((item) => item.metadata.inlineWidget
    ? { width: item.metadata.inlineWidget.width }
    : { text: item.text, font: item.font, letterSpacing: item.letterSpacing });
}

const DEFAULT_PREPARED_CACHE_MAX = 4096;

/**
 * What {@link ParagraphLayoutEngine.layout} needs to know when the paragraph
 * is one line-break-free piece of a bigger one (`layoutTextFrame` splits on
 * `\n`), plus the empty-line policy.
 */
export interface ParagraphLayoutExtras extends PositionExtras {
  /** Lay out an empty paragraph as one line at its first run's size (a strut). */
  strut?: boolean;
  /** Source text per run, before whitespace collapsing. Default: the runs' texts. */
  sourceTexts?: string[];
  /** Offset of this piece in the source paragraph text. Default 0. */
  sourceStart?: number;
  /** A `\n` follows this piece (counted into its last line's `endIndex`). */
  endsWithBreak?: boolean;
}

export class ParagraphLayoutEngine {
  /**
   * PreparedRichInline by profile key → mode + options → head → tail (see
   * {@link preparedKeyOf}), in two generations (an approximate LRU without a
   * delete + re-insert per hit): new entries and hits from the old generation
   * go to the young one; when the young one fills half the bound, it becomes
   * the old one and the old one is dropped. At most `cacheMax` entries in all.
   */
  private young: PreparedLevels = new Map();
  private old: PreparedLevels = new Map();
  private youngSize = 0;
  private readonly half: number;
  private readonly cacheMax: number;

  constructor(cacheMax: number = DEFAULT_PREPARED_CACHE_MAX) {
    this.cacheMax = cacheMax > 0 ? cacheMax : DEFAULT_PREPARED_CACHE_MAX;
    this.half = Math.max(1, this.cacheMax >> 1);
  }

  /** Drop all cached prepared-line data (e.g. on document close). */
  clearCache(): void {
    this.young = new Map();
    this.old = new Map();
    this.youngSize = 0;
  }

  private getPrepared(profileKey: string, opts: string, head: string, tail: string): PreparedRichInline | undefined {
    const y = this.young.get(profileKey)?.get(opts)?.get(head)?.get(tail);
    if (y !== undefined) return y;
    const o = this.old.get(profileKey)?.get(opts)?.get(head);
    const p = o?.get(tail);
    if (p !== undefined) {
      o!.delete(tail);
      this.putPrepared(profileKey, opts, head, tail, p);
    }
    return p;
  }

  private putPrepared(profileKey: string, opts: string, head: string, tail: string, p: PreparedRichInline): void {
    if (this.youngSize >= this.half) {
      this.old = this.cacheMax === 1 ? new Map() : this.young;
      this.young = new Map();
      this.youngSize = 0;
    }
    let byOpts = this.young.get(profileKey);
    if (byOpts === undefined) this.young.set(profileKey, (byOpts = new Map()));
    let byHead = byOpts.get(opts);
    if (byHead === undefined) byOpts.set(opts, (byHead = new Map()));
    let m = byHead.get(head);
    if (m === undefined) byHead.set(head, (m = new Map()));
    m.set(tail, p);
    this.youngSize++;
  }

  /**
   * Layout a single paragraph — basic variant.
   *
   * @param paragraph — input paragraph
   * @param maxWidth — available container width (px)
   * @param fontProvider — optional metrics provider (default: fontMetricsProvider)
   * @returns ParagraphLayoutResult with Line[]
   */
  layout(
    paragraph: Paragraph,
    maxWidth: number,
    yOffset: number = 0,
    fontProvider?: IFontMetricsProvider,
    listStyle?: ListStyle,
    listIndex?: number,
    listMarkerWidth?: number,
    wantGlyphAdvances: boolean = false,
    mode?: 'browser' | 'office',
    onMissingFont: OnMissingFont = 'throw',
    markMissingGlyphs: boolean = false,
    extras: ParagraphLayoutExtras = {},
  ): ParagraphLayoutResult {
    const provider = fontProvider || fontMetricsProvider;

    // Per-call mode overrides the provider's global mode
    const renderMode = mode ?? provider.getMode();

    // Phase 1: Compile (super / subscript size and shift depend on the mode)
    const items = compileParagraph(paragraph, renderMode);

    // Phase 1b: resolve each run's fontFamily (name or fallback list) to one
    // concrete registered family, before prepare/positioning see it.
    // Fast path: with the default 'throw' policy a plain-string family needs no
    // work here — downstream `getMetrics` throws `FontNotFoundError` just the
    // same. Only fallback lists, or 'substitute' mode, pay for resolution.
    const warnings: LayoutWarning[] = [];
    if (onMissingFont === 'substitute' || items.some((it) => Array.isArray(it.metadata.style.fontFamily))) {
      const resolver = (fontProvider ?? fontMetricsProvider) as unknown as {
        getFont: any; getRegisteredFamilies: any;
      };
      for (const item of items) {
        const st = item.metadata.style;
        const { family, warning } = resolveFontFamily(
          resolver,
          st.fontFamily as unknown as string | string[],
          String(st.fontWeight || 400),
          st.fontStyle || 'normal',
          onMissingFont,
        );
        if (family !== (st.fontFamily as unknown as string)) {
          (st as { fontFamily: string }).fontFamily = family;
          item.font = `${st.fontStyle || 'normal'} ${st.fontWeight} ${item.metadata.effectiveFontSize}px ${family}`;
        }
        if (warning) warnings.push({ ...warning, runIndex: item.metadata.originalRunIndex });
      }
    }

    // Phase 2: Prepare (cached, bounded LRU keyed on prepare-relevant fields only).
    // The measure profile changes fragment widths (kerning / ligatures) and thus
    // line-break points, so it is part of the key.
    const profileKey = getMeasureProfileKey();
    const optsKey = preparedOptionsKey(paragraph, renderMode);
    preparedKeyOf(items);
    const head = keyHead;
    const tail = keyTail;
    let prepared = this.getPrepared(profileKey, optsKey, head, tail);
    if (prepared === undefined) {
      prepared = prepareRichInline(toPretextItems(items), richInlineOptions(paragraph));
      this.putPrepared(profileKey, optsKey, head, tail, prepared);
    }


    // Build measureText callback: single fontkit pass, caches advances.
    let lastFamily: string | undefined = '\u0000';
    let lastWeight: string | undefined;
    let lastStyle: string | undefined;
    let lastRegistered: FontFace | undefined;
    const measureTextFn = (
      text: string,
      fontSize: number,
      fontFamily?: string,
      fontWeight?: string,
      fontStyle?: string,
    ): number => {
      if (!text) return 0;

      // `shape` profile: width comes from fontkit layout() (kerning + ligatures)
      // — the per-code-point advance array can't represent it. Line breaking
      // (pretext measure context) is on the same profile, so the two agree.
      const prof = getMeasureProfile();
      // consecutive measurements are mostly in the same font
      let registered: FontFace | undefined;
      if (fontFamily === lastFamily && fontWeight === lastWeight && fontStyle === lastStyle) {
        registered = lastRegistered;
      } else {
        registered = fontMetricsProvider.getFont(fontFamily || 'Arial', fontWeight || '400', fontStyle || 'normal');
        lastFamily = fontFamily;
        lastWeight = fontWeight;
        lastStyle = fontStyle;
        lastRegistered = registered;
      }
      if (registered) {
        const font = sizedFont(registered, fontSize);
        const scale = fontSize / font.unitsPerEm;
        if (prof.engine === 'shape') {
          return Math.round(measurePx(font._raw, scale, fontSize, text, prof) * 100) / 100;
        }
        // The sum of `computeGlyphAdvances` (Float32 per code point, 0 in the
        // low-surrogate slot), without allocating the array.
        return Math.round(sumAdvancesF32(font._raw, scale, fontSize, prof.advanceQuantum || 0, text) * 100) / 100;
      }
      // unregistered: computeGlyphAdvances throws FontNotFoundError
      const advances = this.computeGlyphAdvances(text, fontSize, fontFamily, fontWeight, fontStyle);
      let total = 0;
      for (let i = 0; i < advances.length; i++) total += advances[i];
      return Math.round(total * 100) / 100;
    };

    // Phase 3: Layout — walk lines, each as wide as the box minus the indents
    // positioning will put on it (`leftIndent`, `indent` on the first line,
    // the list marker zone, `rightIndent`). `nowrap` and `pre` never wrap
    // automatically (`pre` breaks at \n only).
    const effectiveListIndex = paragraph.style.listStyle ? (listIndex ?? 1) : undefined;
    const marker = resolveListMarker(items, paragraph.style, renderMode, measureTextFn, paragraph.style.listStyle, effectiveListIndex, listMarkerWidth, extras);
    const indents = paragraphLineIndents(marker, paragraph.style, paragraph.style.listStyle, extras);
    const ws = paragraph.style.whiteSpace;
    const noWrap = ws === 'nowrap' || ws === 'pre';
    const pretextLines: any[] = [];
    let cursor: RichInlineCursor | undefined;
    for (;;) {
      const lineWidth = noWrap ? Infinity : Math.max(0, maxWidth - (pretextLines.length === 0 ? indents.first : indents.rest) - indents.right);
      const range = layoutNextRichInlineLineRange(prepared, lineWidth, cursor);
      if (range === null) break;
      pretextLines.push(range);
      cursor = range.end;
    }

    // Materialize each line
    const materializedLines: any[] = [];
    for (const range of pretextLines) {
      materializedLines.push(materializeRichInlineLineRange(prepared, range));
    }
    // Nothing to lay out (empty runs only): one strut line at the first run's size.
    if (materializedLines.length === 0 && extras.strut && items.length > 0) {
      materializedLines.push({ fragments: [], width: 0, end: { itemIndex: 0, segmentIndex: 0, graphemeIndex: 0 } });
    }

    const { lines, contentWidth } = positionLines(
      materializedLines,
      items,
      (item) => {
        if (item.metadata.inlineWidget) {
          return inlineWidgetMetrics(item.metadata.inlineWidget, item.metadata.effectiveFontSize);
        }
        if (fontProvider) {
          return fontProvider.getMetrics(
            item.metadata.style.fontFamily,
            item.metadata.effectiveFontSize,
            String(item.metadata.style.fontWeight || 400),
            item.metadata.style.fontStyle || 'normal',
            renderMode,
          );
        }
        return getFontMetricsForItem(item, renderMode);
      },
      paragraph.style,
      maxWidth,
      yOffset,
      renderMode,
      measureTextFn,
      paragraph.id,
      paragraph.style.listStyle,
      effectiveListIndex,
      listMarkerWidth,
      { justifyLastLine: extras.justifyLastLine, noMarker: extras.noMarker, strut: extras.strut && pretextLines.length === 0 },
      marker,
      pieceCacheOf(prepared),
    );

    // Source indices: spans → their range in the source text; lines tile it.
    assignSourceIndices(
      lines,
      extras.sourceTexts ?? paragraph.children.map(sourceTextOf),
      extras.sourceStart ?? 0,
      !preservesSpaces(ws),
      extras.endsWithBreak ?? false,
    );

    // Phase 4b: Fill per-glyph advances — opt-in (SVG "glyph" preset, hit-testing).
    // Skipped by default: it costs O(chars) fontkit lookups + O(chars) array
    // allocation on every layout, and flat/browser/preserve render + plain
    // stacking never read it. `notdefRanges` rides along for free — the glyph
    // path already resolves the same font, and `renderToSVG({ missingGlyph })`
    // needs it. `markMissingGlyphs` requests just the notdef scan for the
    // other presets, without paying for the advance array.
    if (wantGlyphAdvances || markMissingGlyphs) {
    // Per-layout glyph cache: map<text+font+size, Float32Array>
    // Lives only for the duration of one layout() call.
    const glyphCache = new Map<string, Float32Array>();
    // Same lifetime — `null` means "scanned, no misses".
    const notdefCache = new Map<string, NotdefRange[] | null>();
    for (const line of lines) {
      for (const span of line.spans) {
        if (span.type !== 'text' || span.text.length === 0 || span.inlineWidget) continue;
        const weight = String(span.style.fontWeight || 400);
        const style = span.style.fontStyle || 'normal';

        if (wantGlyphAdvances && !span.glyphAdvances) {
          const key = glyphCacheKey(span.text, span.fontMetrics.fontSize, span.style.fontFamily, weight, style);
          const cached = glyphCache.get(key);
          // Keep the Float32Array — half the memory of a boxed number[] and no
          // copy. Consumers (SVGRenderer glyph path, interactive.ts) index it
          // directly. Identical text+font spans share one read-only instance.
          if (cached) {
            span.glyphAdvances = cached;
          } else {
            span.glyphAdvances = this.computeGlyphAdvances(
              span.text, span.fontMetrics.fontSize, span.style.fontFamily, weight, style,
            );
            glyphCache.set(key, span.glyphAdvances);
          }
        }

        if (!span.notdefRanges) {
          const nkey = `${span.style.fontFamily} ${weight} ${style} ${span.text}`;
          let ranges = notdefCache.get(nkey);
          if (ranges === undefined) {
            ranges = this.scanNotdefRanges(span.text, span.style.fontFamily, weight, style) ?? null;
            notdefCache.set(nkey, ranges);
          }
          if (ranges) span.notdefRanges = ranges;
        }
      }
    }
    }

    // Phase 6: Compute height
    const totalHeight = lines.length > 0
      ? lines[lines.length - 1].y + lines[lines.length - 1].height + (paragraph.style.spaceAfter || 0)
      : 0;

    // Phase 7: Content BBox
    const contentHeight = lines.length > 0
      ? lines[lines.length - 1].y + lines[lines.length - 1].height
      : 0;

    return { width: maxWidth, height: totalHeight, lines, contentWidth, contentHeight, warnings: warnings.length ? warnings : undefined };
  }

  /**
   * Layout with per-glyph advance widths filled on every text span
   * (SVG "glyph" preset, caret hit-testing).
   */
  layoutGlyph(
    paragraph: Paragraph,
    maxWidth: number,
    yOffset: number = 0,
  ): ParagraphLayoutResult {
    return this.layout(paragraph, maxWidth, yOffset, undefined, undefined, undefined, undefined, true);
  }

  /**
   * Compute per-character advance widths via FontEngine (fontkit).
   * Returns Float32Array for memory efficiency and faster iteration.
   *
   * Throws FontNotFoundError if the font is not registered.
   */
  private computeGlyphAdvances(
    text: string,
    fontSize: number,
    fontFamily?: string,
    fontWeight?: string,
    fontStyle?: string,
  ): Float32Array {
    const registered = fontMetricsProvider.getFont(
      fontFamily || 'Arial',
      fontWeight || '400',
      fontStyle || 'normal',
    );
    if (!registered) {
      throw new FontNotFoundError(
        fontFamily || 'Arial',
        fontWeight || '400',
        fontStyle || 'normal',
      );
    }
    const font = sizedFont(registered, fontSize);

    const scale = fontSize / font.unitsPerEm;
    const advances = new Float32Array(text.length);
    const q = getMeasureProfile().advanceQuantum || 0;

    const raw = font._raw;
    for (let i = 0; i < text.length; i++) {
      const codePoint = text.codePointAt(i)!;
      // `glyphForCodePoint` maps an unmapped code point to `.notdef`; its box
      // advance has nothing to do with the fallback glyph the browser paints,
      // so the per-glyph `x` would collide with the next character. Reserve
      // the shared estimate instead (see FontEngine `_getGlyph`).
      const advance = codePointAdvance(raw, codePoint);
      advances[i] = advance != null ? (q ? Math.round((advance * scale) / q) * q : advance * scale) : fontSize * MISSING_GLYPH_FACTOR;
      if (codePoint > 0xffff) i++;
    }

    return advances;
  }

  /**
   * Half-open `[start, end)` UTF-16 ranges of `text` that the resolved font
   * does not cover (fontkit maps them to `.notdef`). Adjacent misses merge.
   * Returns `undefined` when nothing is missing or the family itself is
   * unregistered (that path is reported via `result.warnings`, not here).
   *
   * Char indices, not code points — a surrogate pair spans two units so the
   * renderer can `text.slice(start, end)` directly.
   */
  private scanNotdefRanges(
    text: string,
    fontFamily?: string,
    fontWeight?: string,
    fontStyle?: string,
  ): NotdefRange[] | undefined {
    const font = fontMetricsProvider.getFont(fontFamily || 'Arial', fontWeight || '400', fontStyle || 'normal');
    if (!font) return undefined;
    const raw = font._raw;

    let ranges: NotdefRange[] | undefined;
    for (let i = 0; i < text.length; i++) {
      const cp = text.codePointAt(i)!;
      const units = cp > 0xffff ? 2 : 1;
      if (codePointAdvance(raw, cp) === null && !raw.hasGlyphForCodePoint(cp)) {
        const last = ranges && ranges[ranges.length - 1];
        if (last && last.end === i) last.end = i + units;
        else (ranges ??= []).push({ start: i, end: i + units });
      }
      if (units === 2) i++;
    }
    return ranges;
  }
}

/** Singleton */
export const paragraphLayoutEngine: ParagraphLayoutEngine = new ParagraphLayoutEngine();
