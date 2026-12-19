/**
 * Document.ts — Input types (Logical level).
 *
 * Hierarchy: TextFrame → Paragraph[] → TextRun[]
 *
 * TextFrame is the root container (a text box on canvas).
 * Paragraph is the block-level unit (paragraph with spacing, alignment).
 * TextRun is the inline-level unit (a styled text fragment).
 *
 * Based on W3C CSS Text, CSS Writing Modes, CSS Multi-column specs.
 *
 * @see {@link https://www.w3.org/TR/css-text-3/ | CSS Text Module Level 3}
 * @see {@link https://www.w3.org/TR/css-writing-modes-3/ | CSS Writing Modes Level 3}
 * @see {@link https://www.w3.org/TR/css-multicol-1/ | CSS Multi-column Layout Level 1}
 */

// ── Union types ─────────────────────────────────────────────────────────

/**
 * Block flow direction (writing mode).
 *
 * Determines how lines stack relative to each other:
 * - `horizontal-tb`: lines flow horizontally top-to-bottom (Latin, Cyrillic, default).
 * - `vertical-rl`: lines flow vertically right-to-left (traditional CJK, per-glyph
 *   upright/rotated via {@link TextOrientation}).
 * - `vertical-lr`: lines flow vertically left-to-right (Mongolian, some UI scenarios).
 * - `sideways-rl`: the whole text block is laid out horizontally, then rotated
 *   90° **clockwise** as a rigid unit; wrapped lines stack right-to-left. A single
 *   line reads top-to-bottom. Matches PowerPoint `bodyPr vert="vert"`.
 * - `sideways-lr`: same, rotated 90° **counter-clockwise**; wrapped lines stack
 *   left-to-right, a line reads bottom-to-top. Matches PowerPoint `vert="vert270"`.
 *
 * **Layout impact:**
 *  Under `horizontal-tb`, `wrap` clips by **width**, `autofit` shrinks by **height**.
 *  Under `vertical-*` / `sideways-*`, `wrap` clips by **height**, `autofit` shrinks
 *  by **width** (width and height swap roles).
 *
 * **Implementation status:** `sideways-rl` / `sideways-lr` are implemented as a
 * post-layout affine transform (the engine reports it on
 * `TextFrameLayoutResult.transform`; the renderer applies it). `vertical-rl` /
 * `vertical-lr` with per-glyph orientation are **not yet implemented** — they are
 * accepted by the type but currently laid out as `horizontal-tb`.
 *
 * @see {@link https://www.w3.org/TR/css-writing-modes-4/#block-flow | CSS Writing Modes: block flow}
 */
export type WritingMode =
  | 'horizontal-tb'
  | 'vertical-rl'
  | 'vertical-lr'
  | 'sideways-rl'
  | 'sideways-lr';

/**
 * Character orientation inside a vertical line.
 *
 * Only applies when `writingMode !== 'horizontal-tb'`:
 * - `mixed`: Latin digits/letters are rotated 90°, CJK glyphs remain upright.
 * - `upright`: **all** characters stand upright (stacked vertically).
 * - `sideways`: the whole text block is rotated 90° (like a rotated box).
 *
 * @see {@link https://www.w3.org/TR/css-writing-modes-3/#text-orientation | CSS Writing Modes: text-orientation}
 */
export type TextOrientation = 'mixed' | 'upright' | 'sideways';

/**
 * Horizontal text alignment within a line.
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#text-align-property | CSS Text: text-align}
 */
export type TextAlignment = 'left' | 'center' | 'right' | 'justify';

/**
 * Alignment of the **last** line in a justified paragraph.
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#text-align-last-property | CSS Text: text-align-last}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type TextAlignLast = 'auto' | 'start' | 'end' | 'left' | 'right' | 'center' | 'justify';

/**
 * Word-break rules (how to break lines within words).
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#word-break-property | CSS Text: word-break}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type WordBreak = 'normal' | 'break-all' | 'keep-all' | 'break-word';

/**
 * Strictness of line-break rules (mainly for CJK).
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#line-break-property | CSS Text: line-break}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type LineBreak = 'auto' | 'loose' | 'normal' | 'strict' | 'anywhere';

/**
 * Overflow wrap behavior (whether long words can break).
 *
 * `'normal'` (the default) matches real browsers: a word wider than the
 * available width overflows the line rather than being split. PowerPoint
 * breaks such a word inside instead — pass `'break-word'` for that in
 * `mode: 'office'` (here, or for a whole layout via
 * `LayoutOptions.overflowWrap`; scripts/office-metrics/TEXT-FEATURES-RESULTS.md); it is
 * not the office default because it would also split words under an
 * intrinsic-width probe (`width: 1e-3`).
 * `'break-word'` / `'anywhere'` force a break at grapheme boundaries
 * when a word doesn't fit — `'anywhere'` also lets that break point count
 * toward min-content sizing (both mapped to the same fallback here).
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#overflow-wrap-property | CSS Text: overflow-wrap}
 */
export type OverflowWrap = 'normal' | 'break-word' | 'anywhere';

/**
 * Text decoration line style.
 *
 * @see {@link https://www.w3.org/TR/css-text-decor-3/#text-decoration-style-property | CSS Text Decoration: text-decoration-style}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type TextDecorationStyle = 'solid' | 'double' | 'dotted' | 'dashed' | 'wavy';

/**
 * Text case transform.
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#text-transform-property | CSS Text: text-transform}
 */
export type TextTransform = 'none' | 'uppercase' | 'lowercase' | 'capitalize';

/**
 * Dominant baseline used for vertical alignment within a line.
 *
 * @see {@link https://www.w3.org/TR/css-inline-3/#dominant-baseline-property | CSS Inline Layout: dominant-baseline}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type DominantBaseline = 'auto' | 'text-bottom' | 'alphabetic' | 'ideographic' | 'middle' | 'central' | 'mathematical' | 'hanging' | 'text-top';

/**
 * Edge used to measure the line box height (font metric edge).
 *
 * @see {@link https://www.w3.org/TR/css-inline-3/#line-fit-edge | CSS Inline Layout: line-fit-edge}
 * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
 */
export type LineFitEdge = 'leading' | 'text' | 'cap' | 'ex' | 'ideographic' | 'ideographic-ink' | 'alphabetic';

/**
 * Vertical alignment of the whole text block inside the frame.
 *
 * - `top`: text starts at the top edge.
 * - `middle`: text is centered vertically.
 * - `bottom`: text sits at the bottom edge.
 */
export type VerticalAlignment = 'top' | 'middle' | 'bottom';

/**
 * Subscript / superscript script mode.
 *
 * - `normal`: no script shift.
 * - `sub`: subscript (lowered, smaller).
 * - `super`: superscript (raised, smaller).
 */
export type ScriptType = 'normal' | 'sub' | 'super';

/**
 * CSS `white-space` equivalent.
 *
 * Controls how whitespace and line breaks are handled inside a paragraph.
 * - `'normal'`: collapse whitespace, auto-wrap.
 * - `'nowrap'`: collapse whitespace, no wrap.
 * - `'pre'`: preserve whitespace, wrap on newline only.
 * - `'pre-line'`: collapse whitespace, wrap on newline and auto-wrap.
 * - `'pre-wrap'`: preserve whitespace, wrap on newline and auto-wrap; spaces
 *   at the end of a line hang (they don't wrap and don't count for fit).
 *
 * `mode: 'office'` defaults to `'pre-wrap'` when the paragraph leaves this
 * unset — PowerPoint keeps every space (leading, repeated, trailing).
 *
 * @see {@link https://www.w3.org/TR/css-text-3/#white-space-property | CSS Text: white-space}
 */
export type WhiteSpace = 'normal' | 'nowrap' | 'pre' | 'pre-line' | 'pre-wrap';

/**
 * Type of list marker.
 *
 * - `'bullet'`: unordered list (disc, circle, square).
 * - `'number'`: ordered list (decimal, roman, alpha).
 * - `'none'`: no list marker.
 */
export type ListType = 'bullet' | 'number' | 'none';

/**
 * Numbering format for ordered lists.
 *
 * - `'decimal'`: 1, 2, 3, ...
 * - `'upper-roman'`: I, II, III, ...
 * - `'lower-roman'`: i, ii, iii, ...
 * - `'upper-alpha'`: A, B, C, ...
 * - `'lower-alpha'`: a, b, c, ...
 *
 * @see {@link https://www.w3.org/TR/css-lists-3/#counter-format | CSS Lists: counter-format}
 */
export type NumberFormat = 'decimal' | 'upper-roman' | 'lower-roman' | 'upper-alpha' | 'lower-alpha';

/**
 * Position of the list marker relative to the text.
 *
 * - `'outside'`: marker hangs to the left of the text block (default). All lines
 *   share the same indent — the marker sits inside the indent zone.
 * - `'inside'`: marker is the first inline element in the text flow, on the first
 *   line only.
 *
 * @see {@link https://www.w3.org/TR/css-lists-3/#list-style-position-property | CSS Lists: list-style-position}
 */
export type ListStylePosition = 'outside' | 'inside';

// ── Autofit ─────────────────────────────────────────────────────────────

/**
 * Configuration for automatic font-size reduction (autofit).
 *
 * When `enabled` is true, the layout engine will scale down the font size
 * of **all** runs proportionally so the text fits inside the frame's
 * `width` × `height`. The scaling stops at `minFontSize`.
 *
 * @example
 * ```ts
 * { enabled: true, minFontSize: 10, maxFontSize: 24, baseFontSize: 18 }
 * ```
 *
 * @see {@link TextFrame.autofit}
 */
export interface AutofitConfig {
  /** Whether autofit is active. */
  enabled: boolean;
  /**
   * Minimum font size in px.
   * The engine will never shrink text below this threshold.
   */
  minFontSize?: number;
  /**
   * Maximum font size in px.
   * The engine will never grow text above this threshold.
   */
  maxFontSize?: number;
  /**
   * Base font size used as a reference when `TextRun.fontSize`
   * is interpreted as a relative scale factor.
   *
   * @todo Currently `TextRun.fontSize` is absolute px.
   *       In future it may be a ratio relative to this base.
   */
  baseFontSize?: number;
}

// ── TextRun (inline-level) ──────────────────────────────────────────────

/**
 * A single inline run of styled text.
 *
 * This replaces the earlier `TextRunNode` + `TextStyleNode` pair;
 * all style properties are **flattened** directly onto the run.
 *
 * Each run represents a continuous piece of text with uniform styling.
 * Consecutive runs with different styles are split by the input parser.
 *
 * @example
 * ```ts
 * { text: "Hello", fontFamily: "Arial", fontSize: 16, fontWeight: "bold", color: "#000" }
 * ```
 */
export interface TextRun {
  /**
   * Run kind:
   * - `'text'` — plain text (the most common case).
   * - `'inline-box'` — an inline widget placeholder (`\uFFFC`).
   */
  type: 'text' | 'inline-box';
  /** The text content of this run (or `\uFFFC` for inline-box). */
  text: string;
  /**
   * Inline widget data (only when `type === 'inline-box'`).
   * Represents an embedded object (image, icon, etc.) that sits
   * inside the text flow.
   */
  inlineWidget?: InlineWidget;

  // ── Flattened style ───────────────────────────────────────────────

  /**
   * Font family name, or a CSS-style fallback list tried in order
   * (e.g. `"Arial"` or `["Inter", "Arial", "sans-serif"]`). The layout result
   * always reports the concrete family that was used; see
   * `LayoutOptions.onMissingFont`.
   */
  fontFamily: string | string[];
  /** Font size in px. */
  fontSize: number;
  /** Font weight: `'normal'`, `'bold'`, or a numeric CSS weight (100–900). */
  fontWeight: 'normal' | 'bold' | number;
  /** Font style. */
  fontStyle: 'normal' | 'italic';
  /** Text color in any CSS-compatible format (hex, rgb, named). */
  color: string;
  /** Background color (optional). */
  backgroundColor?: string;
  /** Letter-spacing (tracking) in px. `0` means default. */
  letterSpacing?: number;
  /** Subscript / superscript override. */
  script?: ScriptType;

  // ── Text decoration ───────────────────────────────────────────────

  /** Underline decoration. */
  underline?: boolean;
  /** Strikethrough decoration. */
  strikethrough?: boolean;
  /**
   * Font size of the element that *set* each decoration — CSS's "decorating
   * box". Chrome draws a decoration with that element's thickness and
   * position, not each nested run's: `<u>ab <span style="font-size:48px">X</span></u>`
   * gets one thin 16px underline under the 48px text too. The SVG `browser`
   * preset uses it where a decorated run mixes font sizes; omitted, the run's
   * own `fontSize` is the box. Set by `@vyaz/converters`.
   */
  decorationFontSize?: { underline?: number; strikethrough?: number };
  /** Overline decoration. @experimental Accepted in the type but ignored by the layout engine (no-op until implemented). */
  overline?: boolean;
  /** Underline / overline / strikethrough line style. @experimental Accepted in the type but ignored by the layout engine (no-op until implemented). */
  textDecorationStyle?: TextDecorationStyle;
  /** Underline / overline / strikethrough line color. @experimental Accepted in the type but ignored by the layout engine (no-op until implemented). */
  textDecorationColor?: string;

  // ── Text transform ────────────────────────────────────────────────

  /** Case transform (uppercase, lowercase, capitalize). */
  textTransform?: TextTransform;
  /** Force full-width characters (CJK). @experimental Accepted in the type but ignored by the layout engine (no-op until implemented). */
  fullWidth?: boolean;
  /** Convert small kana to full-size kana. @experimental Accepted in the type but ignored by the layout engine (no-op until implemented). */
  fullSizeKana?: boolean;

  // ── Extension data ───────────────────────────────────────────────

  /**
   * Free-form metadata for features the layout engine itself never
   * interprets — e.g. `@vyaz/converters` carrying an `<a>`'s `href` through
   * to `@vyaz/renderer`, which wraps the run's painted output in `<a
   * href="…">` for the `browser`/`preserve` presets. A key's meaning is a
   * contract between whichever writer sets it and whichever reader consumes
   * it; layout treats this purely as opaque pass-through (no effect on
   * measurement, wrapping, or positioning). Modelled on unist's `data` node
   * field (the remark/rehype AST spec) for the same reason: keep the base
   * type lean instead of growing a named field per cross-cutting feature.
   */
  data?: Record<string, string>;
}

/**
 * A `TextRun` after the layout engine has resolved its `fontFamily` fallback
 * list down to one concrete registered family. This is what `Span.style` and
 * the compiled items carry — never a `string[]`.
 */
export type ResolvedTextRun = Omit<TextRun, 'fontFamily'> & { fontFamily: string };

/**
 * Data for an inline widget (embedded object inside text flow).
 *
 * Inline widgets behave like a single character glyph with a fixed
 * width and height. They sit on the baseline by default.
 *
 * @example
 * An inline icon (24×24 px) embedded in a sentence:
 * ```ts
 * { width: 24, height: 24, baselineOffset: 0 }
 * ```
 */
export interface InlineWidget {
  /** Width of the widget in px. */
  width: number;
  /** Height of the widget in px. */
  height: number;
  /**
   * Offset from the baseline (in px).
   * Positive = widget descends below the baseline.
   * Negative = widget ascends above the baseline.
   */
  baselineOffset?: number;
  /**
   * Opaque key a renderer can use to look up the widget's actual content
   * (e.g. `renderToSVG`'s `inlineBoxes[id]` SVG fragment). The layout engine
   * only reserves the `width` × `height` box; it never reads this.
   */
  id?: string;
}

// ── ListStyle (block-level list configuration) ──────────────────────────

/**
 * Configuration for list markers (bullet or numbered).
 *
 * Applies to the paragraph via `ParagraphStyle.listStyle`.
 * Nested lists are supported via the `level` field (0-based).
 *
 * **Width consistency:**
 * For `position: 'outside'`, all lines share the same indent regardless of
 * marker width. Paragraph indentation = `bulletIndent` (or default `fontSize * 1.5`).
 * The marker is positioned inside that zone. If the marker text is wider than
 * the indent zone, `bulletIndent` is expanded to fit the **widest marker**
 * across the entire list group during layout.
 *
 * @see {@link https://www.w3.org/TR/css-lists-3/ | CSS Lists and Counters Module Level 3}
 *
 * @example
 * ```ts
 * // Simple bullet list
 * { type: 'bullet', position: 'outside', bulletChar: '•' }
 *
 * // Numbered list starting at 5
 * { type: 'number', numberFormat: 'decimal', startNumber: 5 }
 * ```
 */
export interface ListStyle {
  /** List type. */
  type: ListType;

  /** List nesting level (0-based). 0 = top-level. */
  level?: number;

  /** Marker position. Defaults to `'outside'`. */
  position?: ListStylePosition;

  /**
   * Override marker character for bullet lists.
   * If not set, defaults depend on `level`:
   * - level 0: `'•'` (U+2022 BULLET)
   * - level 1: `'○'` (U+25CB WHITE CIRCLE)
   * - level 2: `'▪'` (U+25AA BLACK SMALL SQUARE)
   */
  bulletChar?: string;

  /** Numbering format (only used when `type === 'number'`). Defaults to `'decimal'`. */
  numberFormat?: NumberFormat;

  /**
   * Starting number for numbered lists. Defaults to 1. On a later item it
   * starts a new count unless it equals the current count's own start or the
   * next number (so it can be set on every item, as DrawingML `startAt` and
   * `@vyaz/converters`' `<ol start>` do).
   */
  startNumber?: number;

  /**
   * Indent in px for the marker zone.
   * All lines of the paragraph share this indent (for `outside` position).
   * Default: `fontSize * 1.5` (from the paragraph-level font size).
   *
   * For numbered lists, the engine expands this to fit the widest marker
   * across the entire list group.
   */
  bulletIndent?: number;

  /**
   * Per-level indent overrides (indexed by nesting level).
   * E.g. `indents[1]` is the indent for level 1 (first nested).
   * Falls back to `bulletIndent * (level + 1)` if not specified.
   */
  indents?: number[];

  /**
   * Marker size relative to the paragraph's first run (DrawingML `buSzPct`
   * / 100 000, e.g. `0.5` = 50 %). Defaults to `1` for numbers; for bullets
   * `0.9` in `mode: 'browser'` and `1` in `mode: 'office'` (PowerPoint's
   * default, measured).
   */
  bulletSize?: number;

  /**
   * Font family for the marker (DrawingML `buFont`). Defaults to the font of
   * the paragraph's first run.
   */
  bulletFont?: string;
}

// ── Paragraph (block-level) ─────────────────────────────────────────────

/**
 * Block-level style for a paragraph.
 *
 * Controls alignment, spacing, indentation,
 * and line-breaking rules for all runs inside the paragraph.
 *
 * @see {@link https://www.w3.org/TR/css-text-3/ | CSS Text Module Level 3}
 */
export interface ParagraphStyle {
  /** Horizontal text alignment. */
  alignment: TextAlignment;
  /**
   * Line height as a **multiplier** relative to the font size.
   * E.g. `1.4` means 1.4× the computed font height.
   *
   * @todo Support for absolute px values via a `lineHeightUnit` field.
   */
  lineHeight: number;
  /** Space **before** this paragraph (top margin) in px. */
  spaceBefore: number;
  /** Space **after** this paragraph (bottom margin) in px. */
  spaceAfter: number;
  /**
   * Left indent (first-line indent / "red line") in px.
   * Applies only to the first line of the paragraph.
   *
   * @todo Rename or alias as `textIndent` for consistency with CSS.
   */
  indent?: number;
  /** Left margin for the whole paragraph in px. */
  leftIndent?: number;
  /** Right margin for the whole paragraph in px. */
  rightIndent?: number;
  /**
   * Indentation of the first line in px.
   * If set, overrides the generic `indent` for the first line.
   *
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  textIndent?: number;
  /** Letter-spacing (tracking) for the whole paragraph in px. */
  letterSpacing?: number;
  /**
   * Alignment of the **last** line of a justified paragraph.
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  textAlignLast?: TextAlignLast;
  /**
   * Word-break rules (CJK / non-CJK). `'keep-all'` keeps Chinese, Japanese and
   * Korean words whole, breaking only where non-CJK text would (spaces,
   * punctuation), like CSS `word-break: keep-all`.
   * @experimental Only `'normal'` (default) and `'keep-all'` are laid out;
   * `'break-all'` / `'break-word'` are accepted and laid out as `'normal'`.
   */
  wordBreak?: WordBreak;
  /**
   * Line-break strictness (CJK).
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  lineBreak?: LineBreak;
  /**
   * Overflow-wrap / word-wrap behaviour. See {@link OverflowWrap}. Defaults
   * to `'normal'` when unset.
   */
  overflowWrap?: OverflowWrap;
  /**
   * Whether hyphenation is allowed.
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  hyphens?: boolean;
  /**
   * Whether a line may break after a hyphen (`-` U+002D, `‐` U+2010) inside a
   * word or number — `well-│known`, `2024-│10-06`. Default `true`, which is
   * what browsers and PowerPoint do. `false` keeps hyphenated words and
   * codes (`TEST-1234`, dates, phone numbers) on one line, like U+2011.
   * Unrelated to {@link ParagraphStyle.hyphens} (automatic hyphenation).
   */
  hyphenBreak?: boolean;
  /**
   * CSS `white-space` behaviour:
   * - `'normal'`: collapse whitespace, auto-wrap.
   * - `'nowrap'`: collapse whitespace, no wrap.
   * - `'pre'`: preserve whitespace, wrap on newline only.
   * - `'pre-line'`: collapse whitespace, wrap on newline and auto-wrap.
   */
  whiteSpace?: WhiteSpace;

  /**
   * List marker configuration (bullet or numbered).
   * When set, the paragraph is treated as a list item.
   */
  listStyle?: ListStyle;

  /**
   * Whether to restart numbering for this paragraph.
   * Only has effect when `listStyle.type === 'number'`.
   * When `true`, the auto-numbering counter resets to `listStyle.startNumber || 1`
   * for this paragraph and subsequent ones in the same sequence.
   */
  listRestart?: boolean;

  /**
   * A vertical rule drawn along the paragraph's left edge, e.g. `<blockquote>`'s
   * indent bar. Painted per-line (one short vertical segment per laid-out
   * `Line`, at that line's left edge) rather than as one shape spanning the
   * whole paragraph — consecutive lines sit flush against each other, so the
   * segments read as a single continuous bar without the layout engine having
   * to track a paragraph's overall bounding box.
   *
   * @see {@link Paragraph.rule} for a full-width horizontal rule (`<hr>`) —
   *      a different construct: that one *replaces* a paragraph's content,
   *      this one decorates a paragraph that still has normal text content.
   */
  leftRule?: { width: number; color: string };
}

/**
 * A single paragraph (block-level text container).
 *
 * Contains one or more `TextRun` children that form the paragraph content.
 *
 * @example
 * ```ts
 * {
 *   id: "p-1",
 *   style: { alignment: "left", lineHeight: 1.4, spaceBefore: 0, spaceAfter: 12 },
 *   children: [
 *     { text: "Hello ", fontFamily: "Arial", fontSize: 16, fontWeight: "bold", color: "#000" },
 *     { text: "world!", fontFamily: "Arial", fontSize: 16, fontWeight: "normal", color: "#333" },
 *   ]
 * }
 * ```
 */
export interface Paragraph {
  /** Unique identifier for this paragraph (optional, for debugging). */
  id?: string;
  /** Block-level paragraph style. */
  style: ParagraphStyle;
  /** Inline-level text runs forming the paragraph. */
  children: TextRun[];
  /**
   * When set, this paragraph **is** a horizontal rule (`<hr>`) — `children`
   * is ignored (should be `[]`) and the paragraph lays out as a single line
   * spanning the full available content width, painted as a horizontal bar
   * `thickness` px tall instead of text. `style.spaceBefore`/`spaceAfter`
   * still apply as the rule's own vertical margin.
   */
  rule?: { thickness: number; color: string };
  /**
   * Style of the paragraph's end mark — DrawingML `a:endParaRPr`. It sizes the
   * lines that have no run of their own to take a size from:
   *
   * - an empty paragraph (`children: []`), which otherwise falls back to
   *   `DEFAULT_TEXT_STYLE.fontSize`;
   * - the trailing empty line after a final `\n` in `mode: 'office'`, which
   *   otherwise takes the style of the run holding that `\n`.
   *
   * With a `fontFamily`, the line is laid out with that font's real metrics;
   * without one, only `fontSize` is used. Lines with text are not affected.
   */
  endRunStyle?: ParagraphEndRunStyle;
}

/** {@link Paragraph.endRunStyle} — the run properties of a paragraph's end mark. */
export type ParagraphEndRunStyle = Partial<Pick<TextRun, 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle'>>;

// ── Multi-column config ─────────────────────────────────────────────────

/**
 * Configuration for multi-column layout (flowing columns).
 *
 * Follows the CSS Multi-column Layout model:
 * the **parent** frame holds a single flow of paragraphs;
 * the layout engine automatically breaks the content into columns
 * based on `columnCount` and `columnGap`.
 *
 * Columns are **not** independent containers with their own paragraphs.
 * If you need independent columns (each with separate content),
 * use multiple `TextFrame` instances placed side-by-side.
 *
 * @see {@link https://www.w3.org/TR/css-multicol-1/ | CSS Multi-column Layout Level 1}
 */
export interface MultiColumnConfig {
  /** Number of columns (like CSS `column-count`). */
  count: number;
  /** Gap between columns in px (like CSS `column-gap`). */
  gap: number;
  /**
   * Column fill strategy:
   * - `'auto'`: fill columns sequentially (top-to-bottom, then next column).
   * - `'balance'`: distribute lines evenly across columns.
   *
   * Defaults to `'auto'` when absent.
   *
   * @see {@link https://www.w3.org/TR/css-multicol-1/#cf | CSS Multi-column: column-fill}
   * @todo `'balance'` not yet implemented.
   */
  fill?: 'auto' | 'balance';
}

// ── TextFrame (root container) ──────────────────────────────────────────

/**
 * Root text container — a text box on a canvas.
 *
 * This replaces the earlier `RichTextDocument`.
 * It holds geometry, text flow settings, and the paragraph array.
 *
 * **Wrap & Autofit interaction:**
 * - When `wrap` is `true`, the layout engine breaks lines at `width`.
 * - When `autofit.enabled` is `true`, the engine shrinks the font
 *   proportionally to fit the text inside `width` × `height`.
 *
 * @example
 * ```ts
 * {
 *   width: 600,
 *   height: 400,
 *   wrap: true,
 *   autofit: { enabled: true, minFontSize: 10, maxFontSize: 24 },
 *   writingMode: "horizontal-tb",
 *   verticalAlignment: "top",
 *   paragraphs: [ /* ... *\/ ]
 * }
 * ```
 */
export interface TextFrame {
  /**
   * Container width in px.
   *
   * When set — text wraps by this width (if `wrap=true`). Used as the inline-size
   * for horizontal-tb writing mode. When `undefined` — auto (fit-content).
   */
  width?: number;
  /**
   * Container height in px.
   *
   * When set — may clip content or trigger autofit. When `undefined` — auto
   * (content determines height, `contentHeight` from the layout result).
   */
  height?: number;
  /**
   * Whether line wrapping is enabled.
   * `true` = lines break when they exceed `width` (or `height` in vertical mode).
   * `false` = text overflows (may be clipped or trigger autofit).
   */
  wrap: boolean;
  /** Autofit (auto font-size reduction) configuration. */
  autofit?: AutofitConfig;
  /**
   * Writing mode (block flow direction).
   * Defaults to `'horizontal-tb'` when absent.
   */
  writingMode?: WritingMode;
  /**
   * Character orientation in vertical mode.
   * Ignored when `writingMode === 'horizontal-tb'`.
   */
  textOrientation?: TextOrientation;
  /**
   * Rigid clockwise rotation of the **whole** text block, in degrees, applied
   * after layout as an affine transform about the frame-box centre. This does
   * **not** affect line breaking, measurement or positioning — only the final
   * render transform. Mirrors PowerPoint's shape rotation (`<a:xfrm rot>`).
   *
   * Composes with `writingMode: 'sideways-*'` (which contributes its own ±90°).
   * `0`, `90`, `180`, `270` are the exercised values; other angles are accepted
   * and rotate about the centre without expanding the canvas bounding box.
   *
   * The engine folds this together with the writing-mode rotation and reports
   * the result on `TextFrameLayoutResult.transform`.
   */
  rotation?: number;
  /**
   * Base text direction (important for bidi).
   * `'ltr'` = left-to-right, `'rtl'` = right-to-left.
   */
  direction?: 'ltr' | 'rtl';
  /** Vertical alignment of the content block inside the frame. */
  verticalAlignment?: VerticalAlignment;
  /**
   * Dominant baseline for inline alignment.
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  dominantBaseline?: DominantBaseline;
  /**
   * Font metric edge used for line box height.
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  lineFitEdge?: LineFitEdge;
  /**
   * Inner padding of the frame.
   * Text layout starts at `x + padding.left`, `y + padding.top`.
   */
  padding?: {
    /** Top padding in px. */
    top: number;
    /** Right padding in px. */
    right: number;
    /** Bottom padding in px. */
    bottom: number;
    /** Left padding in px. */
    left: number;
  };
  /**
   * Multi-column layout configuration.
   * When set, paragraphs are automatically broken into columns.
   * @experimental Accepted in the type but ignored by the layout engine (no-op until implemented).
   */
  columns?: MultiColumnConfig;
  /** Paragraphs forming the text content. */
  paragraphs: Paragraph[];
  /**
   * Default style inherited by all `TextRun` children.
   * Any field omitted in a `TextRun` will fall back to this value.
   */
  defaultStyle?: Partial<Omit<TextRun, 'text' | 'type' | 'inlineWidget'>>;
}

// ── Default values ──────────────────────────────────────────────────────

/**
 * Default paragraph style used when a `Paragraph` omits its `style` field.
 */
export const DEFAULT_PARAGRAPH_STYLE: ParagraphStyle = Object.freeze({
  alignment: 'left',
  lineHeight: 1.15,
  spaceBefore: 0,
  spaceAfter: 0,
  whiteSpace: 'normal',
});

/**
 * Default text style used when a `TextRun` omits style fields
 * and no `defaultStyle` is set on the `TextFrame`.
 */
export const DEFAULT_TEXT_STYLE: Partial<TextRun> = Object.freeze({
  fontFamily: 'Arial',
  fontSize: 12,
  fontWeight: 'normal',
  fontStyle: 'normal',
  color: '#000000',
});