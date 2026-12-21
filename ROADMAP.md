# Roadmap

Direction, not a schedule. Order within a section is rough priority.

## Shipped since 0.7.2 (Unreleased)

See `CHANGELOG.md` → Unreleased for details.

- `LayoutOptions.units: 'pt' | 'px'` — office-mode defaults (1/8 pt grid,
  kerning from 12 pt, 1 pt text-box padding) converted for px callers.
- `TableLayoutOptions.cellBorders: 'overlay'` — PowerPoint's table border
  model: the border does not move the cell text.
- `Paragraph.endRunStyle` (≈ `a:endParaRPr`) — sizes empty paragraphs and the
  empty line after a final `\n` in office mode.
- `LayoutOptions.overflowWrap` — layout-wide default; with `mode: 'office'`,
  `'break-word'` matches PowerPoint's breaks of overlong words.
- `TableCellStyle.slots: 'reserve'` + `slotGap` — room for `before` / `after`.
- Fixes: a font family with a quote in its name; table cells now get the text
  layout options; `Span.glyphAdvances` carry kerning / ligatures (the `glyph`
  preset no longer paints kerned text wider than measured).

## Next

- **`mode: 'office'` justify on lines mixing space sizes or tracked spaces.**
  vyaz gives every space of a justified line the same extra on top of its
  advance and tracking (what Chrome, LibreOffice Impress and Writer do).
  PowerPoint 16.93 does not, measured through its object model (per-character
  widths) on Arial:
  - a space of size *s* is `0.5·s + C` wide, `C` shared by the line: a 32 pt
    space is 8.00 pt wider than a 16 pt one at every box width tried (20 / 24
    / 32 / 48 pt → +2 / 4 / 8 / 16), where the font's own advances differ by
    0.28 em per pt; lines PowerPoint compresses below natural deviate up to
    ~0.9 pt;
  - a tracked space is `max(the line's plain space, advance + spc)`: the
    justify extra absorbs its tracking (spc 1 / 3 / 6 pt), while the tracking
    of the letter before it stays.

  On lines whose spaces share one size and no tracking both rules equal the
  current one, so the text-features oracle (`j-multirun`, `j-mixed-size`,
  `sp-justify`) matches to 0.02 pt and could not show this. Error today: word
  starts up to 2.9 pt off with tracked spaces, up to 4 pt with 32 pt spaces.
  Word follows PowerPoint with ~0.44·Δs. Office only; browser keeps the equal
  extra. Needs these cases in `text-features-cases.ts`, then the rule in
  `PositioningEngine` justify.
- **Motion hooks — track text across re-layouts.** Layout is a pure, sub-ms
  function, so motion tools (Remotion, Motion Canvas) can re-lay out every
  frame — a Remotion promo reel built on Vyaz does exactly that, and had to
  rebuild two things the engine already knows:
  - ~~**Character offset on `Span`.** Add `span.startIndex` (offset in the
    paragraph's text) — enough to key every glyph to a stable source
    character and animate it between two layouts (FLIP).~~ Shipped:
    `Span.startIndex` / `endIndex` (half-open range in the paragraph's text,
    `LayoutTypes.ts`). Run-level identity already flows through:
    `TextRun.data` is copied into `span.style.data`.
  - **Word / segment boundaries in the result.** Line breaking already
    segments with `Intl.Segmenter` (`granularity: 'word'`, vendored pretext
    `analysis.js`), but the result exposes no word index, so a caller
    animating words (stagger, "word moved to the next line") re-splits on
    spaces — wrong for CJK, Thai and punctuation. Expose the segment per
    span (e.g. `span.wordIndex` / a `segments` table on the line).
- **Simpler, more reliable font registration.** `fontMetricsProvider.registerFont(family, {weight, style}, buffer)`
  today needs the caller to already have: the font's bytes in hand, its own
  correct weight/style labels, and — for a system font — the right file path
  for the current OS (every ad-hoc script in `scripts/office-metrics/` this
  cycle hand-rolled its own `firstExisting(['/Library/Fonts/X.ttf',
  '/System/Library/Fonts/Supplemental/X.ttf'])`, macOS-only, no Windows/Linux
  paths at all). A working, cross-platform version of exactly this already
  exists as a **test-only** helper
  (`packages/core/tests/helpers.ts` `registerArialVariants` — uses
  `get-system-fonts` + fontkit's `subfamilyName` to auto-detect weight/style
  per file) but was never promoted to the public API. Candidate shape:
  `registerSystemFont(familyName, opts?)` — locate every installed weight/
  style variant of a family by name (`get-system-fonts`, already a
  dependency), auto-detect weight/style per file instead of requiring them
  up front, register all variants in one call, and surface a clear error
  (not a silent miss) when the family isn't installed. Node/Bun-only
  (system font discovery doesn't apply in a browser bundle;
  `registerFont(family, opts, buffer)` stays the primitive both build on).
- **Shaping by default** for the `browser` / `preserve` SVG presets — distinct
  from `LayoutOptions.shaping`, which defaults to `true` for `mode: 'office'`
  (v0.4.8: kerning from 12pt on fonts with a `kern` table only — PowerPoint
  fidelity, see `scripts/office-metrics/RESULTS.md`). This item
  is the SVG-preset side: `browser`/`preserve` still default to unshaped
  per-character positioning, so ligature-heavy fonts don't paint quite what a
  real browser would. The `glyph` preset gets shaped per-cluster advances so
  ligature-heavy fonts position correctly (today its per-character `x` is
  naive).
- ~~**`registerWebFont(family, url, opts)`** — one call that feeds both the metrics
  engine and `document.fonts`.~~ Shipped as `registerFont` in `@vyaz/renderer`.
- **Turkish-correct `text-transform`** — `transformText()` (`utils/textTransform.ts`)
  uses locale-independent `.toUpperCase()`/`.toLowerCase()`; Turkish's dotted/
  dotless I needs locale casing instead (confirmed: `'i'.toUpperCase()` → `'I'`,
  `'i'.toLocaleUpperCase('tr')` → `'İ'`; same the other way for `'I'`→`'ı'`).
  Silently wrong today for any `uppercase`/`lowercase`/`capitalize` run tagged
  Turkish — needs a `lang`/locale signal on the run (not in `TextRun` today)
  to know when to use `tr` casing instead of the default.
- **Browser parity — what is still off against Chrome** (measured, see
  `CHANGELOG.md` 0.5.0 for what already matches):
  - **CSS strut** — a line box is at least the paragraph font's own inline box
    in CSS; the document model has no paragraph-level font, so a line made
    only of smaller runs (`<small>`, a lone `<sub>`) comes out shorter than in
    Chrome. Needs a paragraph default font on `ParagraphStyle`. (Empty lines
    can already be sized by `Paragraph.endRunStyle` — the office
    `a:endParaRPr` counterpart — but that does not raise a line that has
    smaller text on it.)
  - **`<sup>` / `<sub>`** — Chrome: `font-size: smaller` (parent / 1.2),
    raise by `parentSize / 3 + 1`, lower by `parentSize / 5 + 1`, nested
    shifts add up (`<sup><sub>` sits just above the baseline). vyaz: fixed
    0.65 size, −0.4 / +0.25 em, and a single-level `TextRun.script`.
    Browser-only constants plus a nesting-aware shift in the model.
  - **Skip-ink on explicit decoration lines** — mixed-size underlines are
    drawn as `<line>`s (decorating-box rule) and cross descenders; Chrome
    skips them. Needs glyph outlines at the underline band.
- **Re-vendor pretext after 1.0.1 / 1.1.** Upstream `main` after 1.0.0 fixed
  line breaking around U+200B (ZERO WIDTH SPACE) (chenglou/pretext #521,
  #525), not released yet. Pull it in with `vendor:pretext` once a release
  ships, keeping the vendored patches (`VENDOR.json`).
- **Browser bundle duplicates fontkit.** `dist/index.browser.js` inlines
  fontkit 2.0.4, so a consumer that also uses fontkit ships it twice. Mark it
  `external` in the browser build (and declare it as a dependency the bundler
  resolves), or move to fontkit 3 and re-check the measured widths.
- **Per-glyph font fallback** — walk a family chain for a missing code point
  instead of falling back to `.notdef` / a `0.5em` estimate.
- **`text-decoration` styles** — dashed / dotted / wavy, custom colour and
  thickness (the types already accept them; the engine ignores them).
- **SVG-only text effects** — a paint-time pass in `@vyaz/renderer` for features
  the layout engine cannot position for but SVG renders natively: `overline`,
  decoration style/colour, `text-shadow`, glyph stroke / gradient fill,
  small-caps. Emitted as presentation attributes / `<filter>` over the finished
  `<text>`, metrics untouched.
- **Canvas renderer** — currently exported but untested and undocumented. Either
  bring it to SVG parity with its own golden corpus, or drop it from the public
  API.

## Later

- **Per-cell segmentation cost at large table sizes** — `bun --cpu-prof-md`
  profiling of `bench/table-throughput.ts` at 200×200 (40,401 cells) shows the
  dominant cost isn't GC (heap snapshot: ~78MB live, in line with allocation
  volume, but CPU self-time has no GC entries near the top) — it's `pretext`'s
  full UAX segmentation (word/line-break analysis, CJK/Arabic detection,
  URL/numeric run merging) running on every cell's content, even a 1-3
  character string. `preparedCacheKey` is keyed on content, so a table with
  mostly-unique short strings (a multiplication table, e.g.) gets a near-100%
  cache miss rate — the segmentation setup cost is paid per cell rather than
  amortized. A fast path that skips the heavy UAX machinery for short,
  plain-ASCII, no-special-character runs could help; needs care not to break
  CJK/Arabic/URL/quote handling for the runs that do need it. Not a problem
  at realistic table sizes (bench/table-throughput.ts's default 100×100 stays
  near-linear); only shows up in the tens-of-thousands-of-cells range.
- **Asymmetric table border corner radii** — `TableStyle`/`TableRowStyle`/
  `TableCellStyle` `rx`/`ry` are uniform (all four corners) today; per-corner
  radii are a possible future addition to `BorderStyles`.
- ~~**`@vyaz/converters` table-nesting depth guard** — `<table>` nested inside a cell
  already converts (recursively, through the inline-box path), but that path
  has no recursion-depth cap, unlike `@vyaz/core`'s `TableFrame`-in-`TableCell`
  primitive (`TableLayoutOptions._depth`, throws past 50 levels). Low risk in
  practice, real risk on untrusted/generated HTML.~~ Shipped (Unreleased):
  `maxTableDepth`, default 8, deeper tables flattened to text rows.
- **`@vyaz/converters` `data:` image size-sniffing cost** — `sniffDataImageSize`
  (`src/image.ts`, the fallback when an `<img>` has no `width`/`height`) fully
  base64-decodes the entire payload into a `Uint8Array` just to read a header:
  ~24 bytes for PNG/GIF, a short marker scan for JPEG, the first ~2 KB of text
  for SVG. On a large photo data URI that is a needless full decode + a
  same-size allocation per image. Decode only a bounded prefix instead (slice
  the base64 to a 4-char boundary — a few KB covers every format's header),
  and/or memoize by `src`. Only bites when authors omit the dimension
  attributes on big inline images; harmless with the attributes present.
- *Not currently prioritized — current script scope is Cyrillic / Latin /
  Turkish, all left-to-right, no complex shaping. Re-open if that scope
  changes.*
  - **RTL & BiDi** — UAX #9 resolution, `direction: rtl`, mirrored alignment.
    `WritingMode` / `direction` are in the type surface; the engine is not.
  - **True vertical writing modes** — `vertical-rl` / `vertical-lr` with
    per-glyph `text-orientation` (`mixed` / `upright`), vertical advance
    metrics, block-axis line breaking. (`sideways-rl` / `sideways-lr` and
    frame `rotation` already ship as a post-layout rigid transform on
    `TextFrameLayoutResult.transform`.)
  - **Complex-script shaping parity** — fontkit's Indic / Arabic / Thai
    shapers are simpler than HarfBuzz. Evaluate a HarfBuzz-wasm path for
    those scripts.
- **Dictionary hyphenation** (soft hyphens already break).
- **Incremental / streaming layout** for very large documents.

## Exploring

- A React / Vue `<VyazText>` wrapper package.
- PDF output from the same `LayoutResult`.
- **`path` SVG preset — font-independent glyph outlines.** Every glyph as an
  actual `<path>` (via fontkit's `glyph.path`, already decoded/memoized per
  glyph internally) instead of `<text>` referencing a font by name — same
  idea as Satori's OG-image output (see `bench/vs-satori.ts`), self-contained
  SVG that needs no font at paint time, at the cost of a much larger payload.
  The expensive step isn't outline decoding (fontkit caches that per glyph)
  but `Path.toSVG()`'s string serialization, which fontkit does *not* cache —
  needs its own cache in `FontEngine`/`FontMetricsProvider`, in font units,
  keyed by `(variantKey, glyphId)` (not fontSize — scale via `transform`),
  computed opt-in at layout time like `glyphAdvances`. `SVGRenderer` would
  also need a `<defs>`/`<use>` dedup pass so a repeated glyph doesn't repeat
  its full path data — without it, output runs 40–50× larger than `flat`/
  `glyph` for exactly that reason.
- **`office` line-box model — open questions (v0.4.6 status).** The line box
  itself is settled and shipped: font-independent `1.2 × maxRunSizeInLine ×
  lnSpc%` (`OFFICE_LINE_BOX_RATIO`), and the `lineHeight === 1` baseline ratio
  is the dominant run's own `winAscFrac` (`OFFICE_BASELINE_RATIO`; 7 fonts,
  12–144 pt, mixed-size lines included), both calibrated against real
  PowerPoint — see `scripts/office-metrics/RESULTS.md` and
  `TEXT-FEATURES-RESULTS.md` §7. Genuinely still open:
  - **Model A vs B for the `1.2` constant** — flat, or `max(1.2, hhea/upm)`?
    Every oracle font tested so far (Roboto, Arial, Great Vibes, Unifont,
    Times New Roman) has `hhea/upm < 1.2`, so it still can't be told apart.
    Needs a large-`hhea` display/script font (Lobster, Pacifico, Alfa Slab
    One) in `scripts/office-metrics/gen-font-grid-diagnostic.ts`.
  - **`useTypoMetrics` fonts' own baseline formula** — fonts with OS/2
    `fsSelection.useTypoMetrics` set don't fit the win ratio above and
    fall back to the flat `0.75` (unverified for that case). Only Unifont
    tested; needs a second such font to derive a real rule instead of a guess.
  - **Office parity gaps found by `text-features-run.ts`** (2026-10-22,
    `TEXT-FEATURES-RESULTS.md` §9–12): ~~`glyphAdvances` are unshaped while
    span widths are shaped, so the glyph preset draws a kerned pair apart
    (`Tr` 48 pt: 1.7 pt)~~ (fixed, Unreleased after 0.7.2); negative `spc` moves the break space to the next line; a PPTX `baseline`
    other than ±30/25 % has no way into `script` (a `baselineShift` would
    carry it); the subscript sits ~1.2 pt higher in PowerPoint's PDF than
    25 % gives, unexplained.
  - **Does PowerPoint wrap where vyaz wraps?** Answered for single-run text in
    v0.4.8 (glyph advances sit on a 1/8pt grid, kerning from 12pt on kern-table
    fonts, 1pt fit padding — verified on the 1336-box `gen-stress.ts` deck). Still open: the original "5 lines vs 3"
    mixed-size run (`mixed-run` in `kern-context.pptx`, re-check with the new
    model), kerning of pairs around a space (Times New Roman 16pt line ≈1.5pt
    short while pretext measured word by word — the engine side is fixed in
    0.7.0, "Kerning with the space"; what is left is re-measuring that line
    against PowerPoint), `AV`/`LT` in Times New Roman
    (0.36pt tighter in PowerPoint than the font), STIX Two Text (kerned in
    PowerPoint without a `kern` table).
  - **Thick table borders** — with `cellBorders: 'overlay'` the text already
    sits where PowerPoint puts it, but PowerPoint draws a cell border centred
    on the grid line (half outside the cell, so a 4 pt border grows the table
    by 2 pt per side) while `renderTableToSVG` paints it inside the cell box.
    Below a point for ¼–1 pt borders; an opt-in centred stroke would change
    the table's outer size (see `DECISIONS.md` §2).
  - **`<a:spcPts>`** (absolute-point line spacing, vs. today's `spcPct`-only
    multiplier) — needs a `lineHeightPts` / `lineHeightUnit` on
    `ParagraphStyle`.
  - **`spcPct < 100%`** — no oracle sample yet; PowerPoint is suspected to
    floor near the real ascent+descent rather than scale linearly.
  - Width: `mode: 'office'` (v0.4.8) rounds every glyph advance to 1/8pt, kerns from
    12pt on fonts with a `kern` table (never Roboto / Inter), and adds 1pt to
    `textBox.width` — PowerPoint-exact for Roboto to the measured 0.06pt, and a
    box sized to `textBox.width` no longer wraps in PowerPoint on any font /
    size / string tried (the stress deck is the open test).

---

Have a use case that needs one of these sooner? Open an issue.
