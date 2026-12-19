/**
 * TextFrameLayoutEngine.ts — Layout a full TextFrame (multi-paragraph).
 *
 * Pipeline:
 *   TextFrame → Paragraph[] → paragraphLayoutEngine.layout() each → merge Line[]
 *
 * Handles:
 * - Paragraph stacking with Y offset accumulation
 * - Multi-column layout (CSS multi-column model)
 * - Padding (left reduces available width, left shifts X)
 * - frame.width/height optional → fitHorizontal/fitVertical flags
 * - List grouping: consecutive paragraphs with listStyle form a list group.
 *   Numbered list indices are auto-incremented within each group.
 *   `listRestart: true` breaks a group and restarts numbering.
 *
 * Multi-column algorithm:
 *   1. Calculate colWidth = (frameWidth - (count-1)*gap - padding) / count
 *   2. Layout each paragraph with maxWidth = colWidth (NOT frame.width)
 *   3. Distribute lines column-by-column (column-fill: auto)
 *   4. If frame.height is set, lines overflow to next column when colHeight exceeded
 *   5. If no frame.height, columns are infinite (all lines stay in column 0)
 */
import type { TextFrame, ListStyle, VerticalAlignment, Paragraph, WritingMode, TextRun, OverflowWrap } from '../types/Document.js';
import { DEFAULT_TEXT_STYLE } from '../types/Document.js';
import type { Line, LayoutWarning } from '../types/LayoutTypes.js';
import { paragraphLayoutEngine, ParagraphLayoutEngine } from './ParagraphLayoutEngine.js';
import { splitParagraphAtHardBreaks } from '../compile/ParagraphCompiler.js';
import type { ParagraphLayoutExtras } from './ParagraphLayoutEngine.js';
import { exactScaler } from './AutoFitEngine.js';
import { formatListNumber, defaultBulletChar } from '../utils/list.js';
import { getMeasureProfile, getMeasureProfileKey, setMeasureProfile, restoreMeasureProfile, type MeasureProfile } from '../measure/FontkitMeasureContext.js';
import { fontMetricsProvider } from '../measure/FontMetricsProvider.js';

/**
 * Result of laying out a full TextFrame.
 *
 * `fitHorizontal` / `fitVertical` tell the renderer which dimension to use:
 * - `'frame'`   → use `frameWidth` / `frameHeight`
 * - `'content'` → use `contentWidth` / `contentHeight`
 */
export interface TextFrameLayoutResult {
  lines: Line[];
  /**
   * CSS-style content box: every line's full `lineHeight` box summed, plus
   * padding. Reported in visual (post-rotation) space. Use it for flow-level
   * stacking / auto-grow — a `lineHeight` > 1 leaves half-leading above the
   * first line and below the last, exactly as a browser block would.
   */
  content: { width: number; height: number };
   /**
   * Text box with the last line's trailing leading trimmed off, in the same
   * (pre-rotation) coordinate space as `lines`, `x` / `y` from the frame origin
   * (padding kept in the offset). Top / left / right are the first line's box
   * top and the widest line's advance extent — unchanged from `content`,
   * because PowerPoint keeps the leading above the first line too. The bottom
   * is the **last line's baseline + its real font descent**, so a
   * `lineHeight` > 1 no longer leaves empty space after the text
   * (`content.height − textBox.height` is that trimmed slack, ~6 pt at 18 pt /
   * spacing 2.0). Use it for PDF / PPTX frame sizing; use `content` / `frame`
   * for flow-level stacking. All zeroes when there are no lines. Callers
   * handling `transform` apply it to this box just like to `lines`.
   */
  textBox: { x: number; y: number; width: number; height: number };
  /** Frame box as given on the input; an axis is omitted when its size was not set. */
  frame: { width?: number; height?: number };
  /**
   * Whether content spills past the frame on each axis. `false` for an axis
   * with no frame size. Use it to decide auto-grow vs clip vs autofit.
   */
  overflow: { horizontal: boolean; vertical: boolean };
  /**
   * Which size a renderer should use per axis: `'frame'` when a frame size was
   * provided, otherwise `'content'`.
   */
  fit: { horizontal: 'frame' | 'content'; vertical: 'frame' | 'content' };
  /** Present when autofit ran — the scale applied and whether it bottomed out. */
  autofit?: AutofitOutcome;
  /**
   * Block flow direction this layout was produced for — echoes
   * `TextFrame.writingMode`, defaulting to `'horizontal-tb'`.
   */
  writingMode: WritingMode;
  /**
   * Post-layout rigid transform to realise `writingMode: 'sideways-*'` and/or
   * `TextFrame.rotation`. Omitted when the net rotation is a multiple of 360°
   * (nothing to apply). `lines`, `content` bbox aside, live in pre-rotation
   * layout space; `content` / `overflow` are reported in **visual** space.
   */
  transform?: FrameTransform;
  /** Non-fatal issues (font fallback / substitution). Omitted when empty. */
  warnings?: LayoutWarning[];
}

/**
 * Rigid transform a renderer applies to {@link TextFrameLayoutResult.lines} so a
 * `sideways-*` writing mode or an explicit `rotation` takes visual effect. The
 * layout math itself (line breaking, measuring, positioning) is unchanged.
 */
export interface FrameTransform {
  /** Net clockwise rotation in degrees, normalised to `[0, 360)`. */
  rotate: number;
  /**
   * The box `lines` occupy in their own pre-rotation coordinate space. The
   * renderer rotates this box about its centre; for `rotate` of 90 / 270 the
   * visible canvas is this box with width and height swapped.
   */
  layoutBox: { width: number; height: number };
}

/**
 * Round a measured width UP to 0.01pt. A box sized to exactly the text width can come out
 * a hair narrower after the consumer's own rounding (PowerPoint boxes are whole EMU,
 * 1pt = 12700, and 1/8pt = 1587.5 EMU) — and PowerPoint then wraps the last word.
 * The epsilon keeps a width that is already on the 0.01 grid from creeping up a step.
 */
function ceilWidth(n: number): number {
  return n <= 0 ? 0 : Math.ceil(n * 100 - 1e-6) / 100;
}

/** Normalise a degree value into `[0, 360)`. */
function normalizeDeg(d: number): number {
  const r = d % 360;
  return r < 0 ? r + 360 : r;
}

/**
 * Resolve the marker text for a list item (needed for width measurement).
 */
function getMarkerTextHelper(listStyle: ListStyle, listIndex: number): string {
  if (listStyle.type === 'bullet') {
    return listStyle.bulletChar ?? defaultBulletChar(listStyle.level ?? 0);
  }
  if (listStyle.type === 'number') {
    const fmt = listStyle.numberFormat ?? 'decimal';
    return formatListNumber(listIndex, fmt) + '.';
  }
  return '';
}

/**
 * `mode: 'office'` paragraph default, applied only when the paragraph leaves
 * `whiteSpace` unset: PowerPoint keeps every space — leading, repeated,
 * trailing (`'pre-wrap'`; scripts/office-metrics/TEXT-FEATURES-RESULTS.md §3).
 *
 * `overflowWrap` keeps its `'normal'` default even here: PowerPoint does break
 * an overlong word inside, but `'break-word'` would also split words under an
 * intrinsic-width probe (`width: 1e-3`). Pass `overflowWrap: 'break-word'` (on
 * the paragraph, or for the whole layout via `LayoutOptions.overflowWrap`) for
 * PowerPoint parity in a real box.
 */
function officeDefaults(p: Paragraph, office: boolean): Paragraph {
  if (!office || p.style.whiteSpace !== undefined) return p;
  return { ...p, style: { ...p.style, whiteSpace: 'pre-wrap' } };
}

/** {@link LayoutOptions.overflowWrap}: the default for a paragraph that leaves its own unset. */
function overflowWrapDefault(p: Paragraph, ow: OverflowWrap | undefined): Paragraph {
  if (ow === undefined || p.style.overflowWrap !== undefined) return p;
  return { ...p, style: { ...p.style, overflowWrap: ow } };
}

/** A hard-break piece with nothing but empty runs. */
function isEmptyPiece(p: Paragraph): boolean {
  return p.children.every((r) => r.type !== 'inline-box' && r.text.length === 0);
}

/**
 * Compute the widest marker of one numbering sequence, used to expand
 * bulletIndent when numbered markers have varying widths (e.g. "9." vs "10.").
 */
function computeMaxMarkerWidth(
  listStyle: ListStyle,
  indices: number[],
  measureText: (text: string, fontSize: number) => number,
): number {
  if (listStyle.type !== 'number') return 0;
  let maxWidth = 0;
  for (const index of indices) {
    const markerText = getMarkerTextHelper(listStyle, index);
    const width = measureText(markerText, 12); // approximate, will be refined by positionLines
    maxWidth = Math.max(maxWidth, width);
  }
  return maxWidth;
}

/**
 * Apply vertical alignment to lines within a column.
 *
 * @param lines — lines belonging to this column (already has correct x/y)
 * @param colHeight — total column height (frame.height or content height)
 */
function applyVerticalAlignment(
  lines: Line[],
  colHeight: number,
  alignment: VerticalAlignment,
): void {
  if (alignment === 'top' || lines.length === 0) return;

  const firstLineY = lines[0].y;
  const lastLineEnd = lines[lines.length - 1].y + lines[lines.length - 1].height;
  const contentHeight = lastLineEnd - firstLineY;
  const extraSpace = colHeight - contentHeight;
  if (extraSpace <= 0) return;

  let offset = 0;
  if (alignment === 'middle') {
    offset = extraSpace / 2;
  } else if (alignment === 'bottom') {
    offset = extraSpace;
  }

  for (const line of lines) {
    line.y += offset;
  }
}

/** Office default: kerning for text this size (pt) and up — DrawingML `kern="1200"`. */
const OFFICE_KERN_MIN_SIZE = 12;
/** Office default: PowerPoint rounds every glyph advance to 1/8 pt. */
const OFFICE_ADVANCE_QUANTUM = 0.125;
/**
 * Office default: added once to `textBox.width` so a box sized to the
 * text does not wrap in PowerPoint.
 *
 * **Why 1pt, not the earlier 0.01 cm (0.2835pt):**
 * PowerPoint snaps each glyph's shaped advance (base + kern) to the 1/8pt
 * grid as a unit. vyaz applies the same grid to the BASE advance and then
 * adds the kerning delta unrounded. The resulting discrepancy is ±1/32pt
 * (= 0.125 / 4) per kerned glyph pair. For a typical business phrase at
 * 12–16pt Arial/Calibri there can be up to ~9 such pairs accumulating in
 * the same direction (9 × 1/32pt ≈ 0.28pt), which almost exhausted the
 * old 0.2835pt budget (empirically: min observed slack 0.004pt, 28 of 118
 * tested phrases below 0.1pt). 1pt comfortably covers ≤ 32 pairs and
 * leaves a visible margin for any remaining measurement noise.
 */
const OFFICE_TEXTBOX_PADDING = 1.0;
/** Caller units per pt, for the office defaults above (CSS px: 96 / 72). */
function unitsPerPt(units: LayoutOptions['units']): number {
  return units === 'px' ? 96 / 72 : 1;
}

/**
 * The measure profile `runFlow` installs for a layout, one frozen object per
 * distinct combination: the profile-keyed caches (its key string, the last
 * shaped-width variant, the unkerned twin) then hit by identity instead of
 * rebuilding a key on every call.
 */
const layoutProfiles = new Map<string, MeasureProfile>();
let lastProfileArgs: [boolean, number | undefined, boolean, number, boolean] | null = null;
let lastProfile: MeasureProfile | null = null;
function layoutProfile(
  shape: boolean,
  kernMinSize: number | undefined,
  kernRequiresTable: boolean,
  quantum: number,
  noOpticalSizing: boolean,
): MeasureProfile {
  const a = lastProfileArgs;
  if (a !== null && a[0] === shape && Object.is(a[1], kernMinSize) && a[2] === kernRequiresTable && Object.is(a[3], quantum) && a[4] === noOpticalSizing) {
    return lastProfile!;
  }
  lastProfileArgs = [shape, kernMinSize, kernRequiresTable, quantum, noOpticalSizing];
  lastProfile = layoutProfileByKey(shape, kernMinSize, kernRequiresTable, quantum, noOpticalSizing);
  return lastProfile;
}
function layoutProfileByKey(
  shape: boolean,
  kernMinSize: number | undefined,
  kernRequiresTable: boolean,
  quantum: number,
  noOpticalSizing: boolean,
): MeasureProfile {
  const key = `${shape ? 1 : 0}|${kernMinSize}|${kernRequiresTable ? 1 : 0}|${quantum}|${noOpticalSizing ? 1 : 0}`;
  let p = layoutProfiles.get(key);
  if (p === undefined) {
    p = Object.freeze({
      engine: shape ? 'shape' : 'advance',
      ...(kernMinSize !== undefined ? { kernMinSize } : {}),
      ...(kernRequiresTable ? { kernRequiresTable: true } : {}),
      ...(quantum ? { advanceQuantum: quantum } : {}),
      ...(noOpticalSizing ? { opticalSizing: false } : {}),
    }) as MeasureProfile;
    if (layoutProfiles.size < 256) layoutProfiles.set(key, p);
  }
  return p;
}

/** Options for {@link layoutTextFrame}. */
export interface LayoutOptions {
  /**
   * Fill `Span.glyphAdvances` on every text span. Needed only by the SVG
   * `glyph` preset and by caret hit-testing; off by default because it costs
   * O(chars) font lookups + allocation on every layout.
   */
  glyphAdvances?: boolean;
  /**
   * Metric mode for this layout, overriding the provider's global mode:
   *   - `'browser'` (default) — CSS/Chrome line-box, hhea ascent/descent
   *   - `'office'` — PowerPoint/DrawingML line-box, OS/2 winAscent/winDescent
   */
  mode?: 'browser' | 'office';
  /**
   * Shrink every run's `fontSize` proportionally until the content fits the
   * frame box. `true` uses defaults; an object bounds the minimum size.
   * The chosen scale is reported on `result.autofit`, on PowerPoint's 1%
   * `fontScale` grid, and it is the scale the returned layout was measured at.
   */
  autofit?: boolean | { minFontSize?: number };
  /**
   * What to do when none of a run's `fontFamily` entries are registered:
   *   - `'throw'` (default) — raise `FontNotFoundError`
   *   - `'substitute'` — use any registered family and add a `result.warnings`
   *     entry instead of failing
   */
  onMissingFont?: 'throw' | 'substitute';
  /**
   * Measure widths through fontkit's `layout()` — GPOS kerning + GSUB ligatures
   * — instead of the default per-code-point advance sum. Applies to line
   * breaking and positioning for this call only.
   *
   * Defaults to `true` when `mode: 'office'` — but there kerning applies only from
   * {@link LayoutOptions.kernMinSize} (12pt) up and only to fonts with a classic `kern`
   * table (PowerPoint's behaviour) — and to `false` otherwise. Pass it explicitly to
   * override either way (an explicit `true` kerns every font at every size).
   */
  shaping?: boolean;
  /**
   * With shaping on, kern only text at this size (pt) and up. Defaults to `12` when
   * `shaping` is left unset in `mode: 'office'` (PowerPoint's default `kern="1200"`); no
   * threshold when `shaping: true` is passed explicitly.
   */
  kernMinSize?: number;
  /**
   * Round every glyph advance to a multiple of this many pt. Defaults to `0.125` in
   * `mode: 'office'` (PowerPoint's 1/8 pt glyph grid — all 266 glyphs of a measured
   * Roboto / Times New Roman alphabet sat on it) and to none elsewhere; `0` turns it off.
   */
  advanceQuantum?: number;
  /**
   * Extra width (pt) added once to `textBox.width` — the widest line, not every line, and
   * not the wrap decision. A box sized exactly to the measured text still wraps its last
   * word in PowerPoint (rounding of kerned advances, whole-EMU boxes). Defaults to
   * `1.0` (pt) in `mode: 'office'`, `0` elsewhere.
   */
  textBoxPadding?: number;
  /**
   * `overflow-wrap` for every paragraph that leaves `style.overflowWrap`
   * unset (a paragraph's own value always wins). Unset = `'normal'`: a word
   * wider than the line overflows it, as before.
   *
   * `'break-word'` breaks such a word at the last grapheme that fits, after
   * the ordinary break opportunities (spaces, hyphens) are used up — what
   * PowerPoint does: with `mode: 'office'` it reproduces PowerPoint's line
   * breaks (checked on PowerPoint for Mac: lone long words, a long word after
   * a short one, after a hyphen, before punctuation, digits, a box narrower
   * than one glyph). It is opt-in, not the office default, because it also
   * splits words under an intrinsic-width probe (`width: 1e-3`).
   */
  overflowWrap?: OverflowWrap;
  /**
   * Unit of every length in this layout — font sizes, frame sizes and the
   * explicit `kernMinSize` / `advanceQuantum` / `textBoxPadding` alike. Only
   * the **`mode: 'office'` defaults** depend on it, because they are
   * PowerPoint constants defined in points:
   *
   * | default            | `'pt'` (default) | `'px'` (96 dpi, 1pt = 4/3 px) |
   * | ------------------ | ---------------- | ----------------------------- |
   * | `advanceQuantum`   | 0.125            | 1/6 ≈ 0.1667                  |
   * | `kernMinSize`      | 12               | 16                            |
   * | `textBoxPadding`   | 1                | 4/3 ≈ 1.333                   |
   *
   * `'pt'` keeps the previous behaviour. A caller that lays out in CSS px and
   * leaves the office defaults on should pass `'px'`; otherwise it gets a
   * 1/8 px grid and kerning from 9 pt. Explicit option values are never
   * converted — they are already in the caller's unit.
   */
  units?: 'pt' | 'px';
  /**
   * Fill `Span.notdefRanges` on every text span — the character ranges no
   * registered font covers. The SVG `glyph` preset always does this (it
   * resolves the same font anyway); set this to get it for the flat / browser
   * / preserve presets, which `renderToSVG({ missingGlyph: 'box' })` reads to
   * draw an explicit placeholder instead of passing the raw code point to the
   * viewer's fallback. Cheap: a cmap lookup per character, no glyph objects.
   */
  markMissingGlyphs?: boolean;
}

/** Autofit outcome, present on the result when {@link LayoutOptions.autofit} was set. */
export interface AutofitOutcome {
  /**
   * Proportional font-size scale applied — the scale the returned layout was
   * measured at, on PowerPoint's 1% `fontScale` grid. `1` = no shrink.
   */
  scale: number;
  /** True when the min-size floor was hit and content still overflows. */
  clampedToMin: boolean;
}

/**
 * CSS 2.1 §8.3.1 collapsed margin of two adjoining vertical margins: the larger
 * of two positives, the more negative of two negatives, their sum otherwise.
 */
function collapseMargin(a: number, b: number): number {
  if (a >= 0 && b >= 0) return Math.max(a, b);
  if (a <= 0 && b <= 0) return Math.min(a, b);
  return a + b;
}

/**
 * Layout a full TextFrame (paragraphs stacked with Y-offset accumulation).
 *
 * Uses a shared default engine with its own bounded prepared-line cache. For
 * isolation, an explicit cache bound, or `clearCache()`, make your own via
 * {@link createLayoutEngine}.
 */
export function layoutTextFrame(frame: TextFrame, options: LayoutOptions = {}): TextFrameLayoutResult {
  return runFlow(frame, options, paragraphLayoutEngine);
}

/** @internal Shared implementation, parameterised by the engine instance. */
export function runFlow(
  frame: TextFrame,
  options: LayoutOptions,
  engine: ParagraphLayoutEngine,
): TextFrameLayoutResult {
  if (options.autofit || frame.autofit?.enabled) {
    return runAutofit(frame, options, engine);
  }
  // mode:'office' mirrors PowerPoint's text metrics (measured on real exports, see
  // scripts/office-metrics/RESULTS.md "Glyph advances"):
  //   - every glyph advance is rounded to a 1/8 pt grid (`advanceQuantum`);
  //   - kerning (GPOS values, identical to the `kern` table for the fonts checked) applies
  //     from `kernMinSize` (12pt = `kern="1200"`) up and only to fonts that carry a classic
  //     `kern` table — Times New Roman / Arial / Calibri yes, Roboto / Inter (GPOS only) never.
  // Explicit options win: `shaping: true` kerns every font at every size, `shaping: false`
  // never kerns, `advanceQuantum: 0` turns the grid off. Other modes: plain advance sum.
  const office = options.mode === 'office';
  const useShaping = options.shaping ?? office;
  const perPt = unitsPerPt(options.units);
  const quantum = options.advanceQuantum ?? (office ? OFFICE_ADVANCE_QUANTUM * perPt : 0);
  // Optical sizing (`opsz` = font size, CSS `font-optical-sizing: auto`) is the
  // browser default; office metrics stay on the registered instance.
  const noOpticalSizing = (options.mode ?? fontMetricsProvider.getMode()) === 'office';
  if (useShaping || quantum || (noOpticalSizing && getMeasureProfile().opticalSizing !== false)) {
    const saved = getMeasureProfile();
    const savedKey = getMeasureProfileKey();
    const shapeDefault = options.shaping === undefined;
    const kernMinSize = options.kernMinSize ?? (shapeDefault && office ? OFFICE_KERN_MIN_SIZE * perPt : undefined);
    setMeasureProfile(layoutProfile(useShaping, useShaping ? kernMinSize : undefined, useShaping && shapeDefault && office, quantum, noOpticalSizing));
    try {
      // The profile is installed: lay out directly (a nested runFlow with the
      // shaping options cleared would only re-check and skip this block).
      return flowLayout(frame, options, engine);
    } finally {
      // nothing ran in between that could change `saved`: put its key back as is
      restoreMeasureProfile(saved, savedKey);
    }
  }
  return flowLayout(frame, options, engine);
}

/**
 * {@link runFlow} once autofit and the measure profile are settled. Reads
 * `glyphAdvances`, `markMissingGlyphs`, `mode`, `onMissingFont`,
 * `overflowWrap`, `textBoxPadding` and `units` of `options` — never the
 * shaping options.
 */
function flowLayout(
  frame: TextFrame,
  options: LayoutOptions,
  engine: ParagraphLayoutEngine,
): TextFrameLayoutResult {
  const wantGlyphAdvances = options.glyphAdvances === true;
  const markMissingGlyphs = options.markMissingGlyphs === true;
  const mode = options.mode;
  const onMissingFont = options.onMissingFont ?? 'throw';
  const warnings: LayoutWarning[] = [];

  // ── Writing mode ─────────────────────────────────────────────────
  // `sideways-*` lays the block out horizontally, then a rigid ±90° turn is
  // reported on the result for the renderer to apply. The only layout-time
  // effect: the inline (wrap) axis runs along the frame's *height*.
  const writingMode: WritingMode = frame.writingMode ?? 'horizontal-tb';
  const sideways = writingMode === 'sideways-rl' || writingMode === 'sideways-lr';

  // ── Multi-column setup ────────────────────────────────────────────
  const leftPad = frame.padding?.left ?? 0;
  const rightPad = frame.padding?.right ?? 0;
  const topPad = frame.padding?.top ?? 0;
  const bottomPad = frame.padding?.bottom ?? 0;

  // Multi-column + sideways is out of scope — the column model is width-based.
  const hasColumns = !sideways && frame.columns != null && frame.columns.count > 1 && frame.width != null;
  let colWidth: number | undefined;
  let colCount = 1;
  let colGap = 0;

  if (hasColumns) {
    colCount = frame.columns!.count;
    colGap = frame.columns!.gap;
    const totalPad = leftPad + rightPad + (colCount - 1) * colGap;
    colWidth = (frame.width! - totalPad) / colCount;
  }

  const colHeight = frame.height != null
    ? frame.height - topPad - bottomPad
    : Infinity;

  const verticalAlign: VerticalAlignment = frame.verticalAlignment ?? 'top';

  // ── List numbering pass ─────────────────────────────────────────
  // PowerPoint's rules (scripts/office-metrics/TEXT-FEATURES-RESULTS.md §11),
  // which nested HTML lists follow too: one counter per level. A deeper item
  // keeps the outer counters running ("1. a. b. 2."); coming back up ends the
  // deeper ones ("2. a."); a paragraph without a list ends them all. A counter
  // also ends — the item starts a new one — when the item's type or number
  // format differs, `listRestart` is set, or it declares a `startNumber` that
  // is neither where the counter started nor where it has got to (DrawingML
  // `startAt` 1, 1, 10 → "1. 2. 10."). office: an empty list paragraph draws
  // no marker and is not counted.
  const officeMode = (mode ?? fontMetricsProvider.getMode()) === 'office';
  // holes read as undefined / not-true: no fill pass per call
  const listIndices: (number | undefined)[] = new Array(frame.paragraphs.length);
  const listMarkerWidths: (number | undefined)[] = new Array(frame.paragraphs.length);
  const listNoMarker: boolean[] = new Array(frame.paragraphs.length);

  interface ListCounter { ls: ListStyle; next: number; members: number[] }
  const counters: (ListCounter | undefined)[] = [];
  const allCounters: ListCounter[] = [];
  for (let i = 0; i < frame.paragraphs.length; i++) {
    const p = frame.paragraphs[i];
    const ls = p.style.listStyle;
    if (!ls || ls.type === 'none') {
      counters.length = 0;
      continue;
    }
    const level = ls.level ?? 0;
    counters.length = level + 1;
    let counter = counters[level];
    const start = ls.startNumber;
    const continues = counter !== undefined
      && counter.ls.type === ls.type
      && (counter.ls.numberFormat ?? 'decimal') === (ls.numberFormat ?? 'decimal')
      && !p.style.listRestart
      && (start === undefined || start === (counter.ls.startNumber ?? 1) || start === counter.next);
    if (!continues) {
      counter = { ls, next: start ?? 1, members: [] };
      counters[level] = counter;
      allCounters.push(counter);
    }
    listIndices[i] = counter!.next;
    if (officeMode && isEmptyPiece(p)) {
      listNoMarker[i] = true;
      continue;
    }
    counter!.next++;
    counter!.members.push(i);
  }

  // Widest marker per counter (browser widens the marker zone to it)
  const measureMarkerWidth = (text: string, fontSize: number): number => text.length * fontSize * 0.6;
  for (const counter of allCounters) {
    const maxMW = computeMaxMarkerWidth(counter.ls, counter.members.map((m) => listIndices[m]!), measureMarkerWidth);
    for (const m of counter.members) listMarkerWidths[m] = maxMW;
  }

  // ── Layout pass ─────────────────────────────────────────────────
  const allLines: Line[] = [];
  let contentWidth = 0;

  const currentColY: number[] = colCount === 1 ? [topPad] : new Array(colCount).fill(topPad);
  // Multi-column lines are collected here first (with the extra space that
  // precedes each), then distributed across columns after every paragraph is
  // laid out — so `balance` knows the total height.
  const colLines: Line[] = [];
  const colGaps: number[] = [];
  let pendingColGap = 0;
  // `mode: 'browser'` collapses adjacent vertical margins (CSS 2.1 §8.3.1): a
  // paragraph's spaceAfter waits here until the next paragraph's spaceBefore
  // is known. office stacks them (PowerPoint adds spcAft + spcBef).
  const collapseMargins = (mode ?? fontMetricsProvider.getMode()) === 'browser';
  let pendingSpaceAfter = 0;

  /**
   * Layout a single paragraph (may be virtual from splitParagraphByHardBreaks).
   * Returns { lines, contentWidth, height }.
   */
  function layoutSingleParagraph(
    p: Paragraph,
    maxWidth: number,
    pIdx: number,
    listIndex?: number,
    listMarkerWidth?: number,
    extras: ParagraphLayoutExtras = {},
  ): { lines: Line[]; height: number; contentWidth: number; warnings?: LayoutWarning[] } {
    const listStyle = p.style.listStyle;

    // Fast path: paragraph has no runs — either a horizontal rule (`<hr>`,
    // p.rule set) spanning the full available width, or a genuinely empty
    // paragraph (hard-break line, from \n separator).
    if (p.children.length === 0) {
      if (p.rule) {
        const thickness = p.rule.thickness;
        return {
          lines: [{
            x: 0, y: 0, width: maxWidth, height: thickness,
            baseline: thickness, ascent: thickness, descent: 0,
            startIndex: 0, endIndex: 0,
            isHardBreak: true,
            rule: { color: p.rule.color },
            spans: [],
          }],
          height: thickness,
          contentWidth: maxWidth,
        };
      }
      // The end mark's style (`a:endParaRPr`) with a family: a strut line in
      // that font, exactly like the empty piece after a final `\n`.
      const end = p.endRunStyle;
      if (end?.fontFamily !== undefined) {
        return layoutSingleParagraph(
          { ...p, children: [{ ...(end as TextRun), type: 'text', text: '' }] },
          maxWidth, pIdx, listIndex, listMarkerWidth, { ...extras, strut: true },
        );
      }
      // No run to take a size from: the end mark's size, else the default font
      // size. office: PowerPoint's 1.2 × size line box, baseline at
      // OFFICE_BASELINE_RATIO.
      const fontSize = end?.fontSize ?? DEFAULT_TEXT_STYLE.fontSize ?? 12;
      const lineHeight = p.style.lineHeight;
      const office = (mode ?? fontMetricsProvider.getMode()) === 'office';
      const lineHeightPx = office ? Math.round(1.2 * fontSize * lineHeight * 100) / 100 : Math.round(fontSize * lineHeight);
      const at = extras.sourceStart ?? 0;
      return {
        lines: [{
          x: 0, y: 0, width: 0, height: lineHeightPx,
          baseline: office ? Math.round(lineHeightPx * 0.75 * 100) / 100 : Math.round(fontSize * 0.8),
          ascent: Math.round(fontSize * 0.8),
          descent: Math.round(fontSize * 0.2),
          startIndex: at, endIndex: at + (extras.endsWithBreak ? 1 : 0),
          isHardBreak: true,
          spans: [],
        }],
        height: lineHeightPx,
        contentWidth: 0,
      };
    }

    const result = engine.layout(
      p,
      maxWidth,
      0, // relative yOffset — we position lines in the caller
      undefined,
      listStyle,
      listIndex,
      listMarkerWidth,
      wantGlyphAdvances,
      mode,
      onMissingFont,
      markMissingGlyphs,
      extras,
    );

    return {
      lines: result.lines,
      height: result.contentHeight,
      contentWidth: result.contentWidth,
      warnings: result.warnings,
    };
  }

  // For non-column layout, we use a single "virtual column" approach
  for (let i = 0; i < frame.paragraphs.length; i++) {
    const p = overflowWrapDefault(officeDefaults(frame.paragraphs[i], officeMode), options.overflowWrap);

    // Zero phase: split `pre`/`pre-line`/`pre-wrap` paragraphs on \n. A
    // trailing \n ends the paragraph's last line in CSS but opens one more,
    // empty line in PowerPoint.
    const pieces = splitParagraphAtHardBreaks(p);
    const hasHardBreak = pieces.length > 1;
    if (!officeMode && hasHardBreak && isEmptyPiece(pieces[pieces.length - 1].paragraph)) pieces.pop();
    // office: the empty line after a final \n takes the end mark's style
    // (`a:endParaRPr`) when the paragraph declares one.
    const endStyle = p.endRunStyle;
    if (endStyle && hasHardBreak) {
      const last = pieces[pieces.length - 1];
      if (isEmptyPiece(last.paragraph) && last.paragraph.children.length > 0) {
        const run = last.paragraph.children[0] as TextRun;
        pieces[pieces.length - 1] = { ...last, paragraph: { ...last.paragraph, children: [{ ...run, ...endStyle, text: '' } as TextRun] } };
      }
    }
    const subParagraphs = pieces.map((piece) => piece.paragraph);

    // Available inline size: colWidth if columns; otherwise the frame's inline
    // axis minus its padding. Under `sideways-*` the inline axis is the frame
    // *height* (wrap clips by height), so read that instead of the width.
    const inlineFrameSize = sideways ? frame.height : frame.width;
    const inlinePadStart = sideways ? topPad : leftPad;
    const inlinePadEnd = sideways ? bottomPad : rightPad;
    const maxWidth = hasColumns
      ? colWidth!
      : inlineFrameSize !== undefined
        ? inlineFrameSize - inlinePadStart - inlinePadEnd
        : Infinity;

    const listIndex = listIndices[i];
    const listMarkerWidth = listMarkerWidths[i];

    // Layout each sub-paragraph
    for (let subIdx = 0; subIdx < subParagraphs.length; subIdx++) {
      // If wrap is disabled, force no-wrap for this call only — clone rather
      // than mutate `subParagraphs[subIdx]`, which for a paragraph with no hard
      // breaks is the *same object* as the caller's `frame.paragraphs[i]`
      // (splitParagraphByHardBreaks returns it unchanged). Mutating `.style`
      // in place used to leak into that shared object, corrupting any other
      // layoutTextFrame() call still holding a reference to it (e.g. measuring
      // the same TextFrame twice, once unconstrained then once wrapped).
      const subPara = frame.wrap === false && subParagraphs[subIdx].style.whiteSpace !== 'nowrap'
        ? { ...subParagraphs[subIdx], style: { ...subParagraphs[subIdx].style, whiteSpace: 'nowrap' as const } }
        : subParagraphs[subIdx];

      // Add spaceBefore only for the first sub-paragraph of each original paragraph
      if (subIdx === 0) {
        const gap = collapseMargins ? collapseMargin(pendingSpaceAfter, p.style.spaceBefore) : p.style.spaceBefore;
        pendingSpaceAfter = 0;
        if (hasColumns) pendingColGap += gap;
        else currentColY[0] += gap;
      }
      const piece = pieces[subIdx];
      const subResult = layoutSingleParagraph(
        subPara,
        maxWidth,
        i,
        listIndex,
        listMarkerWidth,
        {
          // an empty piece is still a line: always in office (every paragraph
          // is), and in CSS when a forced break made it
          strut: officeMode || hasHardBreak,
          sourceTexts: piece.sourceTexts,
          sourceStart: piece.sourceStart,
          endsWithBreak: piece.endsWithBreak,
          justifyLastLine: officeMode && piece.endsWithBreak,
          noMarker: subIdx > 0 || listNoMarker[i] === true,
        },
      );
      if (subResult.warnings) warnings.push(...subResult.warnings);

      for (const line of subResult.lines) {
        if (p.style.leftRule) {
          // Same x on every line of the paragraph regardless of that line's
          // own `line.x` (list markers, per-line indent quirks) — computed
          // pre-`leftPad` since `leftPad` is added identically to `line.x`
          // just below, so it cancels out either way; done here, before
          // that add, to read as "the paragraph's un-indented edge".
          line.leftRule = { x: line.x - (p.style.leftIndent ?? 0) + leftPad, width: p.style.leftRule.width, color: p.style.leftRule.color };
        }
        line.pIdx = i;
        if (!hasColumns) {
          // Non-column: simple accumulation
          line.x += leftPad;
          for (const span of line.spans) {
            span.pIdx = i;
          }
          allLines.push(line);
          contentWidth = Math.max(contentWidth, subResult.contentWidth);
          line.y = currentColY[0];
          currentColY[0] += line.height;
          continue;
        }

        // Multi-column: defer placement — collect the line and the space that
        // precedes it. Distribution happens after all paragraphs are laid out.
        for (const span of line.spans) span.pIdx = i;
        colLines.push(line);
        colGaps.push(pendingColGap);
        pendingColGap = 0;
      }

      // spaceAfter after the LAST sub-paragraph of the original paragraph
      if (subPara === subParagraphs[subParagraphs.length - 1]) {
        if (collapseMargins) pendingSpaceAfter = p.style.spaceAfter;
        else if (hasColumns) pendingColGap += p.style.spaceAfter;
        else currentColY[0] += p.style.spaceAfter;
      }
    } // end for each paragraph
  }
  // The last paragraph's spaceAfter has nothing to collapse with. (Columns drop
  // a trailing gap either way — it never reaches a line.)
  if (pendingSpaceAfter !== 0 && !hasColumns) currentColY[0] += pendingSpaceAfter;

  // ── Multi-column: distribute the collected lines across columns ──────
  if (hasColumns) {
    const totalH = colLines.reduce((s, l, k) => s + l.height + colGaps[k], 0);
    const fill = frame.columns!.fill ?? 'balance';
    // `balance` (default, CSS default + PowerPoint): even split.
    // `auto`: fill each column to the frame height before the next.
    const targetH = fill === 'auto' ? colHeight : totalH / colCount;
    let cc = 0;
    const cy = new Array(colCount).fill(topPad);
    for (let k = 0; k < colLines.length; k++) {
      const line = colLines[k];
      const atColumnTop = cy[cc] === topPad;
      if (
        cc < colCount - 1 &&
        !atColumnTop &&
        cy[cc] + colGaps[k] + line.height > targetH + 0.01
      ) {
        cc++;
      }
      if (cy[cc] !== topPad) cy[cc] += colGaps[k]; // gaps only between lines
      line.x = cc * (colWidth! + colGap) + leftPad;
      line.y = cy[cc];
      line.columnIndex = cc;
      cy[cc] += line.height;
      allLines.push(line);
      contentWidth = Math.max(contentWidth, line.x + line.width + rightPad);
    }
  }

  // ── Apply vertical alignment per column ──────────────────────────
  if (hasColumns && verticalAlign !== 'top' && frame.height != null) {
    const byColumn: Line[][] = new Array(colCount).fill(null).map(() => []);
    for (const line of allLines) {
      const ci = line.columnIndex ?? 0;
      byColumn[ci].push(line);
    }
    for (let c = 0; c < colCount; c++) {
      applyVerticalAlignment(byColumn[c], colHeight, verticalAlign);
    }
  }

  // ── Compute final content dimensions ─────────────────────────────
  if (hasColumns) {
    // contentWidth = total frame width (includes all columns + gaps + padding)
    contentWidth = frame.width!;
  } else {
    contentWidth = ceilWidth(contentWidth + rightPad);
  }

  const lastLine = allLines.length > 0 ? allLines[allLines.length - 1] : null;
  const contentHeight = lastLine
    ? lastLine.y + lastLine.height + bottomPad
    : bottomPad;

  // textBox: content box with the last line's trailing leading trimmed.
  // Top/left/right track the line boxes (PowerPoint keeps the leading above
  // line 1); bottom drops to the last baseline + real font descent, never
  // below the line box (office at spcPct 100 % leaves less than the font's
  // descent under the baseline — nothing to trim there).
  let boxTop = Infinity, tbLeft = Infinity, tbRight = -Infinity, inkBottom = -Infinity;
  for (const l of allLines) {
    if (l.y < boxTop) boxTop = l.y;
    if (l.x < tbLeft) tbLeft = l.x;
    if (l.x + l.width > tbRight) tbRight = l.x + l.width;
    const bottom = Math.min(l.y + l.baseline + l.descent, l.y + l.height);
    if (bottom > inkBottom) inkBottom = bottom;
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const textBox = allLines.length > 0
    ? { x: r2(tbLeft), y: r2(boxTop), width: ceilWidth(tbRight - tbLeft + (options.textBoxPadding ?? (options.mode === 'office' ? OFFICE_TEXTBOX_PADDING * unitsPerPt(options.units) : 0))), height: r2(inkBottom - boxTop) }
    : { x: 0, y: 0, width: 0, height: 0 };

  // ── Post-layout rigid transform (writing-mode + rotation) ────────
  // `sideways-rl` turns the block 90° CW, `sideways-lr` 90° CCW (≡ 270° CW);
  // `frame.rotation` adds on top. `lines` / the `contentWidth`×`contentHeight`
  // bbox are in pre-rotation layout space; `content` / `overflow` below are in
  // post-rotation *visual* space so `frame` stays the box the caller gave.
  const wmRotate = sideways ? (writingMode === 'sideways-rl' ? 90 : 270) : 0;
  const rotate = normalizeDeg(wmRotate + (frame.rotation ?? 0));
  const quarterTurned = rotate === 90 || rotate === 270;

  const visualContentWidth = quarterTurned ? contentHeight : contentWidth;
  const visualContentHeight = quarterTurned ? contentWidth : contentHeight;

  const transform: FrameTransform | undefined = rotate === 0
    ? undefined
    : {
        rotate,
        layoutBox: {
          width: (sideways ? frame.height : frame.width) ?? contentWidth,
          height: (sideways ? frame.width : frame.height) ?? contentHeight,
        },
      };

  const result: TextFrameLayoutResult = {
    lines: allLines,
    content: { width: visualContentWidth, height: visualContentHeight },
    textBox,
    frame: { width: frame.width, height: frame.height },
    overflow: {
      horizontal: frame.width !== undefined && visualContentWidth > frame.width + 0.01,
      vertical: frame.height !== undefined && visualContentHeight > frame.height + 0.01,
    },
    fit: {
      horizontal: frame.width !== undefined ? 'frame' : 'content',
      vertical: frame.height !== undefined ? 'frame' : 'content',
    },
    writingMode,
  };
  // appended in this order, as the conditional spreads they replace did
  if (transform) result.transform = transform;
  if (warnings.length) result.warnings = warnings;
  return result;
}

// ── Autofit ─────────────────────────────────────────────────────────────

/**
 * PowerPoint autofit granularity, in percent: `a:normAutofit/@fontScale` is an
 * integer percentage, so a shape only shrinks in 1% steps of its authored size —
 * 0.4pt on a 40pt run, 0.09pt on a 9.4pt one. Every scale autofit returns sits on
 * this grid, which is what makes the reported scale storable in the PPTX.
 */
const AUTOFIT_SCALE_PERCENT_STEP = 1;

/** Largest run fontSize in the frame (the autofit shrink reference). */
function maxRunFontSize(frame: TextFrame): number {
  let m = 0;
  for (const p of frame.paragraphs)
    for (const r of p.children)
      if (typeof r.fontSize === 'number' && r.fontSize > m) m = r.fontSize;
  return m || (frame.defaultStyle?.fontSize ?? 12);
}

/**
 * Search one proportional font scale so the content fits the frame, then return that
 * layout with `result.autofit` set. One scale for the whole flow, shrink-only.
 *
 * The search walks PowerPoint's 1% grid ({@link AUTOFIT_SCALE_PERCENT_STEP}) for the
 * largest whole percent that fits — the true boundary floored to the grid, so it can
 * never round up past what fits. Candidates are measured at the *exact*
 * `fontSize × percent` (see {@link applyScaleExact}): a rounded-down size passes a fit
 * check the size named by the returned scale would fail, which is how a shape ends up
 * one line in the engine and two lines in PowerPoint. The winning layout is returned
 * as measured, so `result.autofit.scale` is the scale of the grid the caller gets
 * back, not a rounded copy of a finer one.
 */
function runAutofit(
  frame: TextFrame,
  options: LayoutOptions,
  engine: ParagraphLayoutEngine,
): TextFrameLayoutResult {
  const cfg: { minFontSize?: number } =
    options.autofit && typeof options.autofit === 'object'
      ? options.autofit
      : { minFontSize: frame.autofit?.minFontSize };
  const base: LayoutOptions = { ...options, autofit: undefined };

  const fits = (r: TextFrameLayoutResult): boolean =>
    (frame.width == null || r.content.width <= frame.width + 0.5) &&
    (frame.height == null || r.content.height <= frame.height + 0.5);

  const at1 = runFlow(frame, base, engine);
  if (fits(at1)) return { ...at1, autofit: { scale: 1, clampedToMin: false } };

  const minScale = cfg.minFontSize
    ? Math.min(1, Math.max(0.05, cfg.minFontSize / maxRunFontSize(frame)))
    : 0.1;
  // Round the floor up to the grid — `minFontSize` is a promise, and a step below
  // the one it asks for would break it.
  const minPercent = Math.min(100, Math.ceil(minScale * 100 - 1e-9));

  // A smaller run is never wider and never taller (line breaks only merge as the
  // text narrows), so `fits` is monotone in the scale and the largest fitting
  // percent sits at a bisection boundary — seven layout runs, not a hundred.
  const scaled = exactScaler(frame);
  let lo = minPercent;
  let hi = 100 - AUTOFIT_SCALE_PERCENT_STEP;
  let scale: number | null = null;
  let result: TextFrameLayoutResult | null = null;
  while (lo <= hi) {
    const percent = (lo + hi) >> 1;
    const r = runFlow(scaled(percent / 100), base, engine);
    if (fits(r)) {
      scale = percent / 100;
      result = r;
      lo = percent + AUTOFIT_SCALE_PERCENT_STEP;
    } else {
      hi = percent - AUTOFIT_SCALE_PERCENT_STEP;
    }
  }

  if (result !== null && scale !== null) {
    return { ...result, autofit: { scale, clampedToMin: false } };
  }
  // Nothing on the grid fits, down to the floor — report the floor and say so.
  const floored = runFlow(scaled(minPercent / 100), base, engine);
  return { ...floored, autofit: { scale: minPercent / 100, clampedToMin: true } };
}
