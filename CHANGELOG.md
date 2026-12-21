# Changelog

Real bug fixes and features, not every commit — loosely [Keep a Changelog](https://keepachangelog.com/)
format. A docs-only entry is one line. A fix or feature gets enough detail to
act on, the commit(s) it landed in, and a link to the [Roadmap](ROADMAP.md)
item when it closes or advances one.

## [Unreleased]

## [0.9.0] - 2026-12-21

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.8.0 → 0.9.0, the first
release published from `release.yml` (version tag → npm with provenance and
JSR, through GitHub OIDC). Peer ranges are now `^0.9.0` — a `^0.8.0` range
does not include 0.9, so upgrade all three together. The converter passes
`inlineBoxes` to `renderTableToSVG`, which only 0.9 renderers accept.

Mostly `@vyaz/converters`: every HTML element now has a mapping and form
controls are drawn like Chrome's. Converter output changes for HTML that
used those elements (see *Changed*); core and renderer output is unchanged
except the fixes under *Fixed*.

### Added

- **`@vyaz/converters`: form controls and disclosure markers drawn like
  Chrome's.** Checkboxes, radio buttons, the `<select>` arrow, the
  `<details>` triangle and GFM task-list checkboxes are now inline-box SVG
  icons. They follow Chrome's shapes, are sized from the font size (a 13 px
  box at 16 px) and keep the UA margins to the text. Checked controls use
  the accent blue, `disabled` ones are greyed. A task-list box hangs into
  the marker zone, so the item text keeps the list's text column. The
  default font set has no ☐ ☑ ◉ ▸ ▾, and with them the box ran into the
  text. New option `controls: 'svg' | 'glyph'` (default `'svg'`); `'glyph'`
  keeps the characters.
- **`@vyaz/converters`: every other form widget drawn like Chrome's** (under
  the same `controls: 'svg'`), with Chrome's sizes at a 16 px font scaled by
  the run's font size:
  - Text-like `input`s (text, email, password, number, …) are a bordered
    field. The width comes from `size` (7 px per character + 13 px), the
    value sits inside, the placeholder is grey, a password is masked.
  - Date / time inputs show Chrome's format hint and a calendar or clock
    icon.
  - `select` is a bordered box with the chosen option and the chevron
    inside.
  - `textarea` is sized by `rows` / `cols`, with its text and a resize grip.
  - `button` and `input` submit / reset / button / file are a button face
    with the label inside.
  - Range, color, `progress` and `meter` follow Chrome too. `progress` is a
    0.5 em pill with the accent fill, and an indeterminate one is a frozen
    frame of Chrome's animation, not an empty track. `meter` uses Chrome's
    `#107c10` / `#ffb900` / `#d83b01`.
  - `fieldset` gets a groove border with the `legend` in a gap of the top
    border. It is laid out during conversion like a table. With no font
    registered it falls back to the indented form
    (`fieldset-render-failed`).
  - Not drawn: focus rings, hover states, the number spinner, scrollbars.
- **`@vyaz/converters`: the rest of HTML's elements.** Every element of the
  HTML Living Standard now has a mapping. Elements the model can't draw fall
  back to text with a warning instead of disappearing into `dropped[]`.
  - `q` uses quote marks by language (`lang` attribute, new `options.lang`),
    and nested quotes alternate. `bdi` / `bdo` / `dir` insert Unicode bidi
    controls, `wbr` inserts U+200B, `nobr` turns spaces into no-break spaces.
  - Legacy `font` (`color` / `face` / `size`), `center`, the `align`
    attribute, `listing` / `xmp` / `plaintext` (as `pre`) and `dir` (as a
    list) convert.
  - `abbr` / `acronym` / `dfn` keep their `title`, `time` its `datetime` and
    `data` its `value` on `TextRun.data`. The `abbr-title-lost` warning is gone.
  - `figure` is indented and `fieldset` gets an indent and a left rule. `dl`
    no longer warns. `details` / `summary` get a ▸ / ▾ line: a closed body is
    hidden as in a browser (`details-collapsed`, `options.details: 'expand'`
    shows it). An open `dialog` shows, a closed one is dropped.
  - Lists take `ol type` / `ul type` / `li value`. `ol reversed` warns. In
    GFM task lists (`- [ ]` / `- [x]`, or HTML checkboxes) the checkbox
    replaces the bullet with ☐ / ☑.
  - Form controls become static text (`form-control-static`): checkbox and
    radio glyphs, values, grey placeholders, the selected option, button
    labels. `input type=image` converts as an image.
  - `meter` / `progress` become generated bar inline boxes.
  - Media and embeds: `video` uses its poster, and `audio` / `video` /
    `object` / `canvas` use their fallback content. `iframe` / `embed` /
    `frame` become a `[tag: title]` link placeholder
    (`embed-as-placeholder`). `picture` uses its `img`, `object` with an
    `image/*` type converts as an image. `math` becomes plain text, and a
    custom element converts as a span.
  - `ruby` annotations are set inline, in smaller type, in parentheses.
- **`@vyaz/converters`: inline `<svg>`** becomes an inline box after a strict
  allowlist pass. Scripts, styles, `foreignObject`, animation, images,
  `on*` handlers and external references are removed (`svg-sanitized`).
  `id`s are prefixed per box. `options.inlineSvg: 'drop'` restores the old
  behaviour.
- **`@vyaz/converters`: `hardBreak: 'paragraph'`** is implemented: `<br>`
  ends the paragraph, and a list item's continuation line gets no marker.
- **`@vyaz/converters`: `maxTableDepth`** (default 8). A table nested deeper
  is flattened to text rows (`table-depth-exceeded`). Closes the ROADMAP
  item "table-nesting depth guard".

### Changed

- `@vyaz/converters`: elements that used to be dropped now produce output:
  `video` / `audio` / `iframe` / `embed` / `object` / `canvas`, form controls
  and inline `svg`. An input that relied on them vanishing will now show
  placeholder text; check `warnings`.

### Fixed

- **`@vyaz/core`: invisible format characters were measured as missing
  glyphs.** A bidi control (U+2066–2069, U+202A–202E, U+200E/F), ZWJ / ZWNJ,
  word joiner, a variation selector or another Unicode default-ignorable code
  point that the font has no glyph for got the missing-glyph estimate
  (0.5 em), where a browser paints nothing. Each `<bdi>` / `<bdo>` from the
  converter widened its line by 1 em. They now measure zero in both the
  `advance` and `shape` profiles and are not reported as `.notdef`.
- **`@vyaz/renderer` / `@vyaz/converters`: an image or a nested table in an
  HTML table cell painted as a grey placeholder.** `renderTableToSVG` had no
  way to get the cell's inline-box fragments. It now takes `inlineBoxes`
  (forwarded to every cell and slot), and the converter passes its own.
- `@vyaz/converters`: adjacent runs with the same style but different
  `TextRun.data` (two links side by side) were merged. The first `href`
  covered both.

## [0.8.0] - 2026-12-19

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.7.2 → 0.8.0, published
to npm and, for the first time, to [JSR](https://jsr.io/@vyaz) (`deno.json`
per package, TypeScript sources, same version). Peer ranges are now `^0.8.0`
— a `^0.7.0` range does not include 0.8, so upgrade all three together.

PowerPoint parity for tables and office text. Every addition is opt-in and
the default output is unchanged (goldens unchanged), except the bug fixed
under *Fixed*.

### Fixed

- **A font family with a quote in its name lost its text.** `Odd 'Name'` was
  written bare into the CSS font token and the parser stripped its trailing
  quote, so the face was not found: `onMissingFont: 'throw'` raised
  `FontNotFoundError` and the run produced no span. Such a name is now
  written as a CSS string and parsed back as written; other names keep their
  token byte for byte.
- **Table cells ignored the text options.** `layoutTableFrame` forwarded only
  `mode` / `onMissingFont` to cell text, dropping `advanceQuantum`,
  `kernMinSize`, `shaping`, `glyphAdvances`, `textBoxPadding` and
  `markMissingGlyphs` — in the natural-width pass, the final layout,
  `before` / `after` and nested tables. `TableLayoutOptions` now extends the
  new `TableTextLayoutOptions` and forwards all of them.

- **The `glyph` preset painted kerned text wider than its measured width.**
  With shaping on (`shaping: true`, or `mode: 'office'` for kern-table fonts
  from 12 pt) the span width came from the shaped run, but
  `Span.glyphAdvances` were the plain per-code-point advances, so the
  per-glyph `x` positions ignored kerning and ligatures (Arial 20 pt
  "AVATAR WAVE": 144.75 summed vs 136.59 measured). They now come from the
  same shaped run and sum to the span width; a ligature's advance is split
  among its letters in proportion to their own advances. Goldens changed:
  `office-cases/line-spacing-{100,150,200,stacked}/glyph.svg` — the `ffi` of
  "office" (a Roboto ligature) now spans its measured width, shifting the
  rest of that line 1.5 px left.

### Added

- **`TableLayoutOptions.cellBorders: 'inset' | 'overlay'`.** `'overlay'` is
  PowerPoint's model: the border is drawn on the cell edge and the text is
  inset by the padding (cell margins) only. `'inset'` (default) keeps the
  CSS border-box model. Cells report the inset used as
  `TableCellLayoutResult.contentInset`; `renderTableToSVG` places content by
  it.
- **`TableCellStyle.slots: 'overlay' | 'reserve'` and `slotGap`.** With
  `'reserve'` a cell's `before` / `after` are laid out first and their
  natural width + `slotGap` is added to the left / right content inset and
  to the natural-width pass, so the text no longer runs under the marker and
  auto columns grow. Cascades from `defaultCellStyle`; `'overlay'` (default)
  keeps the old behaviour.
- **`LayoutOptions.units: 'pt' | 'px'`.** The `mode: 'office'` defaults are
  PowerPoint constants in points (1/8 pt grid, kerning from 12 pt, 1 pt
  text-box padding); a px caller got a 1/8 px grid and kerning from 9 pt.
  `'px'` converts the defaults (1/6 px, 16 px, 4/3 px); `'pt'` stays the
  default; explicit values are never converted. Tables forward it.
- **`Paragraph.endRunStyle`** (DrawingML `a:endParaRPr`): sizes an empty
  paragraph, which otherwise falls back to `DEFAULT_TEXT_STYLE.fontSize`
  (12), and in office mode the empty line after a final `\n`.
- **`LayoutOptions.overflowWrap`** — the default `overflow-wrap` for
  paragraphs that leave their own unset (unset = `'normal'`, unchanged).
  With `mode: 'office'`, `'break-word'` reproduces PowerPoint's breaks of a
  word wider than the box (checked on PowerPoint for Mac, 8 cases pinned in
  `tests/overflow-wrap-option.test.ts`). Tables forward it.

## [0.7.2] - 2026-12-18

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.7.1 → 0.7.2. 0.7.1 was
not published to npm: from 0.7.0 the next published version is 0.7.2, which
carries everything listed under 0.7.1 too. Peer ranges stay `^0.7.0`.

### Fixed

- **Bun could not import the published packages.** The `"bun"` export
  condition points at `./src/*.ts`, but `files` shipped only `dist/` (and
  `bin/`), so under Bun `import '@vyaz/core'` failed with
  `Cannot find module '@vyaz/core'`; Node was fine (it takes `dist/`). `src/`
  is now in `files` of all three packages, so Bun runs the sources, as it does
  inside this monorepo, and Node keeps `dist/`. `make pack-test` now also
  imports every package (and `@vyaz/core/debug`) from the tarballs under Bun.

## [0.7.1] - 2026-12-18

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.7.0 → 0.7.1. Speed only:
layout output is the same as 0.7.0 (goldens unchanged; 11,768 office, browser
and table layouts byte-identical), no public API removed or changed. Peer
ranges stay `^0.7.0`.

### Performance

Measured against 0.7.0 on one machine, same input (`bench/0.7.1.txt`):

- **Layout 19–41 % faster** on the standard benches: office deck cold
  30.2 → 22.0 ms per 1000 frames, warm 14.4 → 9.9 ms; 100k runs cold
  86 → 53 ms, warm 79 → 50 ms, 1M runs 0.96 → 0.56 s (≈ 1.8M runs/s);
  101×101 table 113 → 92 ms; a 100k-run resize drag 2.54 → 1.77 s. Heap per
  cold layout of 100k runs 368 → 302 MB.
- **A pptx-export-shaped deck up to 3× faster** (new `bench:consumer`: 900
  small PT Sans boxes × 18 widths, `mode: 'office'`): 172 → 57 µs per layout
  cold, 77 → 49 µs warm; fontkit `layout()` calls per cold pass
  107,973 → 1,442. A paragraph of never-seen words 523 → 82 µs, re-wrapping a
  prepared paragraph 12.4 → 4.3 µs, small tables with explicit
  `columnWidths` 36 → 12 ms.
- **Shaping without fontkit for pair-kerning-only text** (`shaping: true`,
  office `shape` profile). Per run, vyaz decides from the font's
  GSUB / GPOS / `kern` tables whether fontkit's shaper could do anything but
  pair kerning; if not, the width is summed from memoised advance and pair
  tables. Latin / Cyrillic / Greek without ligature or context rules on the
  run take this path; everything else (ligatures, marks, astral code points,
  variable-font deltas, `morx`) shapes through fontkit as before; so do fonts
  whose layout tables fontkit cannot decode (e.g. NotoSansCoptic) and
  reverse-chaining GSUB. Widths are bit-identical to fontkit's on every
  fixture font (`shape-tables.test.ts`). (`f0278fc`, `e878d58`)
- **Shaped runs cached in font units**, independent of size: autofit
  candidates and new sizes re-sum a cached run instead of re-shaping it. Two
  generations of 50k runs, Int32-packed for static fonts. (`07038e7`,
  `0aeb874`)
- Code-point advances and font / metrics lookups memoised per font instance;
  one frozen measure profile per option combination; the prepared-paragraph
  cache keyed on the compiled items, two generations instead of an LRU that
  re-inserted on every hit. (`249518e`, `8718c47`, `c369c2f`, `fa1246c`,
  `8f60485`, `44990d9`, `690d942`, `321541b`)
- No RegExp, closures or throwaway arrays per character / fragment / line in
  `assignSourceIndices`, `positionLines` and line building; autofit clones the
  frame once instead of per candidate. (`a19acb8`, `1c31a3b`, `1a6348e`,
  `3ff3a70`, `1523ed0`, `2467273`)
- Tables: cells grouped by row once (was O(rows × cells)); no natural-width
  pass when `columnWidths` are given. (`30d23ce`, `f861eb6`)

### Changed

- **`fontkit` is pinned to exactly `2.0.4`** (was `^2.0.4`). The shaping
  shortcut mirrors fontkit 2.0.4's shaper and reads its tables; a newer
  fontkit could silently diverge. An app that also depends on another fontkit
  version gets a second copy. (`04cbc85`)
- `positionLines()` takes an optional last `precomputedMarker` (the list
  marker the caller already resolved); existing calls are unchanged.
  `setShapeTablesEnabled()` is exported as `@internal` — it turns the
  shortcut off for differential tests and benches.

### Fixed

- **`measurePx` / `shapeRun` no longer modify the `features` object passed
  in** — fontkit writes every feature of its plan (and `kern: true`) into the
  object it is handed; it now gets a copy. (`e878d58`)

### Added

- `bench:consumer` (deck of small office frames, unique / novel paragraphs,
  re-wrap, small tables) and `bench:kernels` with
  `experiments/wasm-kernels/`: no_std Rust line-breaking and advance-sum
  kernels against their JS mirrors. Not wired in — they are < 1 % of a layout
  call, and under Bun the JIT-ed JS ties them. (`e0f4abd`, `e1343cc`)
- Docs: README and `bench/README.md` benchmark tables re-measured on 0.7.1.

## [0.7.0] - 2026-11-05

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.6.0 → 0.7.0.

**Upgrading — read this.** Install the three packages together at `0.7.x`
(the peer ranges are `^0.7.0`; `^0.6.0` does not include it).
`PreparedRichInlineItem` loses `overflowWrap`, `whiteSpace`, `hyphenBreak`,
`extraWidth` and `break`; code that reads `compileParagraph()` items takes
them from `paragraph.style` and `metadata.inlineWidget` instead. Line
breaking follows Chrome's rules, so lines break in different places in CJK
text, around punctuation, in URLs and in words split across runs. The
[upgrade guide](docs/guide/migration.md) has the field mapping and what to
re-check.

### Performance

- **Layout 13–58 % faster with pretext 1.0**, same machine and input
  (`bench/PRETEXT-1.0.txt`): office cold 83 → 35 ms per 1000 frames,
  100k runs cold 126 → 104 ms, warm 118 → 95 ms, 100×100 table 149 → 130 ms,
  a 100k-run resize drag 4.26 → 3.22 s. Render is unchanged by the upgrade.
  README and `bench/README.md` tables re-measured (median of 4 runs); the
  Satori / textkit ratios there are lower than the old figures on 0.0.8
  too — this machine, not a regression.
- **SVG render ~3× faster, byte-identical output.** `escapeXml` returns
  values with nothing to escape as they are (one `test`, then one `replace`
  only when needed) instead of four `replace` passes on every value, and the
  flat `<text>` emit, `serializeSvg` and the table shape helpers build
  attributes by direct concatenation instead of `Object.entries` / `map` /
  `join`. 100k runs, `render flat` 211 → 65 ms; 20k runs, `browser`
  97 → 31 ms, `glyph` 85 → 26 ms. Render is now faster than layout.

### Changed

- **Vendored pretext 0.0.8 → 1.0.0.** Line breaking now follows ports of
  Chrome's own line breaker and its data (CJK punctuation, quotes, dashes,
  URLs, Thai) instead of pretext's rules, and a paragraph's runs are laid out
  as one paragraph: a word split across runs wraps whole, and punctuation
  that starts a run stays with the word before it (0.0.8 could end a line at
  any run boundary). Always Chrome's rules, in every runtime — the vendored
  copy no longer reads the user agent or `<html lang>`, so a document lays
  out the same in Bun, Node and every browser. The measurement seam moved
  (`createContext()` now hands pretext a proxy onto the fontkit context);
  `overflowWrap` and `hyphenBreak` are re-implemented on 1.0 as paragraph
  options of `prepareRichInline()`; vyaz's own per-item `pre-wrap` patches
  are gone — 1.0 takes `whiteSpace: 'pre-wrap'` itself. Browser bundle
  ≈ 980 KB (pretext's break tables). **Output changes** (goldens
  `fonts/roboto-kerning`, `fonts/roboto-cyrillic`, `fonts/inter-weights`,
  `office-cases/letter-spacing` — reviewed: kerning with the space, and the
  negative-letter-spacing line start below).
- `PreparedRichInlineItem` loses `overflowWrap`, `whiteSpace`, `hyphenBreak`,
  `extraWidth` and `break`: those are paragraph options or a box now.

### Added

- **`wordBreak: 'keep-all'`** is laid out (was a no-op): Chinese, Japanese
  and Korean words stay whole. `'break-all'` / `'break-word'` still lay out
  as `'normal'`.
- Docs: an upgrade guide, `docs/guide/migration.md` ("Upgrading" on the
  site), and benchmarks re-measured on 0.7.
- Tests: justify across runs of different weight, size and tracking
  (`j-multirun`, `j-mixed-size` against PowerPoint; an equal share per space
  in `mode: 'browser'`). `mode: 'office'` still differs from PowerPoint on
  lines mixing space sizes or tracked spaces — see [Roadmap](ROADMAP.md).

### Fixed

- **Kerning with the space was ignored with shaping on.** Words were measured
  apart, so a line with pairs like `R W`, `o Y` or `А А` against the space
  was up to a pixel wider than the same line shaped whole; a content box
  sized to it was too wide. pretext 1.0 reads the font's kerning with the
  space (Roboto 32 px "AVATAR Wave To Yo": 289.41 → 288.78, the whole-run
  shaped width). `mode: 'office'` gets it too where it kerns at all (fonts
  with a `kern` table, from 12 pt); not yet checked against PowerPoint — see
  [Roadmap](ROADMAP.md), "kerning of pairs around a space".
- **The collapsed space between two runs could take the wrong run's paint**
  when both had a space (`"aa "` + `" bb"`): it went to the second run; CSS
  keeps the first. pretext now names the run that holds the space
  (`gapItemIndex`), replacing vyaz's guess.
- **Inline boxes were measured as a U+FFFC character plus their width** while
  breaking lines, so a line holding one broke as if it were wider than it
  was. An inline box is now a box of exactly its widget's width, with a break
  opportunity on both sides like `<img>`.
- **Under negative letter spacing a wrapped line started with a space**
  (office `letter-spacing` golden: `x="-3"`, " lazy dog…"), as in
  `sp-minus1` of `scripts/office-metrics/TEXT-FEATURES-RESULTS.md` §2. It now
  starts after the space, as PowerPoint and browsers start it.
- **A text with a missing glyph measured differently whole and in pieces**
  with shaping on: the whole-run width used the `.notdef` box advance, the
  per-character one the shared estimate. Both use the estimate now.

## [0.6.0] - 2026-10-22

`@vyaz/core`, `@vyaz/renderer`, `@vyaz/converters` 0.5.0 → 0.6.0. 0.5.1 was
never released; its measure cache ships here (see Performance).

**Upgrading — read this.** Install the three packages together at `0.6.x`
(the peer ranges are `^0.6.0`; `^0.5.0` does not include it). Layout output
changes in both modes:

- **Both modes:** an indented paragraph or list item that wraps now breaks
  inside its indents — lines that used to run past the box break earlier.
  Nested numbered lists keep counting ("1. a. b. 2.", was "1."). Justify
  stretches every space, single-run paragraphs included. `whiteSpace: 'pre'`
  / `'pre-wrap'` keep their spaces. Blank lines are a strut of their run's
  size. Tracked text split at a line end is positioned with its tracking.
  `Line.startIndex` / `endIndex` are now offsets into the paragraph's source
  text (they counted collapsed text and restarted after every `\n`).
- **`mode: 'office'`:** the single-spacing baseline moves down 0.27–1.8 pt
  (more at larger sizes); list markers sit where PowerPoint puts them;
  underline / strikethrough come from the font tables; trailing spaces are
  not painted; super / subscript are 2/3 size and rise 30 %; `whiteSpace`
  defaults to `'pre-wrap'`.

`mode: 'office'` checked against PowerPoint for Mac 16.93 on justify, list
markers, whitespace, empty lines, underline / strikethrough, hyphen breaks,
the single-spacing baseline, center / right, indents, `spc`, super /
subscript and list levels — 99 text boxes measured through PowerPoint's own object model and PDF export
(`bun scripts/office-metrics/text-features-run.ts`; findings in
`scripts/office-metrics/TEXT-FEATURES-RESULTS.md`). **Office output changes**
(office-cases goldens: trailing spaces no longer painted); browser output
changes for justified single-run text and blank `pre-line` lines (goldens
reviewed, both now match CSS).

### Fixed

- **Office baseline at single line spacing sat too high** — up to 3.8 pt at
  144 pt. At spcPct 100 % PowerPoint puts the baseline at
  `winAscent / (winAscent + winDescent)` of the 1.2 × size line box, not the
  average of the typo and win ratios: measured on 7 fonts (Arial, Roboto,
  Times New Roman, Georgia, Verdana, Courier New, Tahoma) at 12–144 pt, and
  on PowerPoint's SVG export. **Office output changes** (office-cases goldens:
  baselines 0.27–1.8 pt lower). `textBox` no longer reaches below the last
  line box. spcPct ≠ 100 % unchanged. New `office-oracle.test.ts` checks the
  baselines against PowerPoint's SVG exports.
- **Letter-spacing was lost on a run split at a line end** — the pieces
  vyaz measures itself (a word and its trailing space) had no tracking, so
  justify ran up to 14 pt past the box, centred / right-aligned lines sat off,
  and the next span overlapped the tracked glyphs. Both modes.
- **Office super / subscript sized and shifted like PowerPoint.** `script`
  runs in `mode: 'office'` are 2/3 of the run size (was 0.65) and a
  superscript rises 30 % of the size (was 40 %) — PowerPoint's Superscript /
  Subscript buttons, measured. Browser unchanged.
- **A word after a run ending in a space was split at the line end** in
  `pre-wrap` with `overflowWrap: 'break-word'` (the office defaults):
  "wrap su│b" instead of moving "sub" whole. Vendored pretext patch.
- **Indented text ran past the box.** Line breaking used the full box width
  while positioning moved the lines in by `leftIndent`, `indent`, the list
  marker zone and ignored `rightIndent` for the break — an indented
  paragraph overflowed by up to its indent (both modes, since 0.5.0 and
  before). Each line now wraps at its own width; PowerPoint's breaks for an
  indented, centred paragraph match line for line. **Output changes** for
  every indented paragraph or list item long enough to wrap (goldens
  `rich-text-v1/paragraph-block`, `office-cases/list-levels`).
- **List numbering restarted after nested items.** "1. a. b. 2." came out
  "1. a. b. 1."; a nested bullet did the same. Numbering now follows
  PowerPoint (measured, 11 cases) and CSS counters: one counter per level, a
  deeper item keeps the outer count running, coming back up restarts the
  deeper one. A new `numberFormat` or a `startNumber` that does not continue
  the count starts a new sequence (roman from 4 then alpha from 25 gave
  "g. h.", now "y. z."). `mode: 'office'`: an empty numbered paragraph draws
  no marker and is not counted. `@vyaz/converters` no longer warns
  `nested-list`.
- **Justify stretched only the spaces between runs.** A paragraph of one run
  was not justified at all (up to 57 pt short of the edge); a multi-run line
  put all its slack into one gap. Every space of the line now takes an equal
  share, a run of spaces one share per space (both modes). In `office` a line
  ending in `\n` is stretched too, as PowerPoint stretches one ending in
  `<a:br/>`.
- **`Line.startIndex` / `endIndex` counted collapsed text and restarted at 0
  after every `\n`.** They are now offsets into the paragraph's source text,
  lines tile it (a `\n` belongs to the line it ends), and spans get
  `startIndex` / `endIndex` too.
- **Blank lines.** `a\n\nb` laid out four lines (two 12 px blanks), `a\n` two;
  an empty line was always 12 px, and a paragraph with one empty run vanished.
  Now `a\n\nb` is three lines, a blank line is a strut of its run's size, a
  trailing `\n` adds no line in `browser` (CSS) and one in `office`
  (PowerPoint).
- **`whiteSpace: 'pre'` / `'pre-wrap'` collapsed spaces anyway.** They now keep
  them; trailing spaces hang. `pre` no longer wraps automatically.
- **Office list markers** sat right-aligned against the text with a 0.25 em
  gap at 0.9× size. PowerPoint puts the marker left-aligned at
  `marL + indent` (vyaz `leftIndent`) at 100 % of the text size, the text at
  `marL` or straight after a wider marker (per paragraph, no list-wide
  alignment), never kerns auto-numbers and never grows the line for a big
  bullet — office now does the same. A `\n` inside a list item no longer
  draws a second marker.
- **Office trailing spaces** are no longer painted: PowerPoint draws no
  underline under the spaces a line ends with.

### Added

- `Line.decorations` — underline / strikethrough rules with their geometry,
  filled in `mode: 'office'` from the font (`post` underline, `OS/2`
  strikeout): one underline per underlined stretch at the advance-weighted
  size, strikethrough per run (PowerPoint's model, measured 8–144 pt). The SVG
  presets and the Canvas renderer paint these rules instead of their own
  1 px lines. `FontMetrics` gains `underlineTop` / `underlineThickness` /
  `strikeoutTop` / `strikeoutThickness`.
- `Line.pIdx` on every line, empty ones included.
- `mode: 'office'` defaults `whiteSpace` to `'pre-wrap'` when a paragraph
  leaves it unset (PowerPoint keeps every space).
- `ParagraphStyle.hyphenBreak` (default `true`): `false` keeps `well-known`,
  `TEST-1234`, dates and phone numbers on one line.
- `ListStyle.bulletSize` (DrawingML `buSzPct`) and `ListStyle.bulletFont`
  (`buFont`).
- `splitParagraphAtHardBreaks()` — the `\n` pieces of a paragraph with their
  source offsets.
- `scripts/office-metrics/text-features-run.ts` drives PowerPoint for Mac via
  AppleScript (no manual export) and freezes its numbers in
  `text-features.json`.

### Performance

- **`mode: 'office'` (and any `shaping: true` layout) no longer re-shapes the
  same words on every call.** `measurePx` now caches shaped widths per font,
  size and measure profile, shared by line breaking and positioning and kept
  across `layoutTextFrame()` calls (bounded; the plain advance sum is not
  cached — it is already a table lookup). The vendored pretext segment cache is
  keyed by measure profile as well, instead of being flushed twice per office
  layout when the profile was installed and restored. `bun run bench:office`
  (1000 text boxes, shared vocabulary): cold 1320 → 128 ms, warm 90 → 31 ms.
  Output is unchanged. New export `clearMeasureCache()` drops the cached widths
  (e.g. after unloading a large document).

## [0.5.0] - 2026-09-30

`@vyaz/core` 0.4.13 → 0.5.0, `@vyaz/renderer` 0.4.13 → 0.5.0,
`@vyaz/converters` 0.1.1 → 0.5.0 (all three now share one version).

**Upgrading — read this.** `@vyaz/core` is now a *peer* dependency of
`@vyaz/renderer` and `@vyaz/converters` (and `@vyaz/renderer` of converters), so
install them together at the same `0.5.x`: `bun add @vyaz/core @vyaz/renderer`
(+ `@vyaz/converters`). If you inline SVG produced from untrusted input, upgrade
for the [Security](#security) fix. `mode: 'browser'` geometry changed to match
Chrome exactly — line heights and vertical positions move by up to a few px
(the golden snapshots did); `mode: 'office'` output is unchanged.

`mode: 'browser'` brought to Chrome's own numbers, each rule measured in
headless Chromium and frozen as a test oracle. `mode: 'office'` is untouched
(office-cases goldens and office tests unchanged).

### Security

- **SVG attribute injection (stored XSS).** `serializeSvg` wrote attribute
  values without escaping, so a colour such as `red" onload="alert(1)" x="` —
  reachable directly (`color`, `backgroundColor`, `className`) and from
  untrusted HTML through `@vyaz/converters` (`style="color:…"`) — became a real
  attribute on the `<text>` element; CSS mode also let a `;` in a colour add
  declarations. Every attribute value is now escaped (the table renderer's own
  string builders too), colours and font families are validated when the style
  state is built (an invalid colour falls back to `#000000`), the converter drops
  non-colour `color` / `background*` values, and SVG comments cannot contain
  `--`. Any consumer inlining vyaz SVG built from untrusted input should upgrade.
  `inlineBoxes` fragments remain raw by design (caller-supplied SVG). (a8a7479)

### Fixed

- **CI was red on GitHub since 0.4.13's test legs (158 failures on Linux).**
  `DEFAULT_TEXT_STYLE.fontFamily` is `'Arial'` and the tests looked it up in the
  system fonts; the ubuntu runner has none, so layouts came back with zero
  lines — invisible on macOS. CI now installs the real Arial
  (`scripts/ci/install-arial.sh`, `ttf-mscorefonts-installer`) and runs with
  `VYAZ_REQUIRE_ARIAL=1`; without Arial locally the suites that depend on its
  `kern` table skip and the rest run on a Roboto stand-in. (dbd0196)
- **Node: `registerFont` from `@vyaz/renderer` never reached `@vyaz/core`.**
  The renderer's Node bundle inlined a private copy of core (1.77 MB), so the
  font was registered into that copy and `@vyaz/core` threw
  `FontNotFoundError`. The Node build now externalises core like the browser
  bundle (`dist/index.js` 1.77 MB → 57 KB). (7e07654)


- **Browser line box was wrong in 66% of lines (up to 18px at
  `lineHeight: 1`).** The browser branch of `PositioningEngine` rounded the
  line box to whole px, never let it shrink below the rounded content area
  (`max(lineBox, A + D)`) and split leading proportionally. Now each run is a
  CSS inline box as Blink lays it out: hhea ascent/descent rounded to the
  pixel grid, box height `fontSize × lineHeight` on a 1/64px LayoutUnit,
  half-leading truncated (it may be negative — glyphs overflow, the line does
  not grow), the box baseline floored, super/sub shifting their own box; the
  line box bounds them all. Inline-box widgets are atomic. Browser
  `Line.height` is emitted unrounded (exact 1/64 multiples) so the frame no
  longer drifts ~0.005px per line. Oracle:
  `scripts/browser-metrics/capture-line-box.ts` →
  `fixtures/browser-line-box/line-box.json`; `browser-line-box.test.ts`
  matches it 552/552 (single and mixed-size lines: height, baseline,
  3-line pitch). Goldens: line heights such as 14 → 13.8. (ebf6b18)
- **Paragraph spacing collapses in browser mode.** `spaceAfter` of one
  paragraph and `spaceBefore` of the next were added; CSS collapses adjoining
  margins (larger of two positives, more negative of two negatives, sum when
  the signs differ). office still stacks them like PowerPoint. (1572747)
- **A separator space took the next run's decoration.** In
  `<b>lazy</b> <del>Athena</del>` the lone `" "` run was folded into the next
  run's gap and struck through. It now keeps its own style. (f000c68)
- **Highlight / decoration painted on line-end spaces.** Where white-space
  collapses (`normal` / `nowrap` / `pre-line`) CSS removes trailing spaces at
  a line end; a `<mark>` ending in a soft wrap ran ~5px past its last glyph.
  Such spans are now flagged `Span.collapsed` and the SVG / Canvas renderers
  skip painting them. browser mode only. (f000c68)

### Added

- **Optical sizing (`opsz`) in browser mode.** A variable font whose `opsz`
  axis is left free at registration is instanced at
  `opsz = clamp(fontSize, min, max)` per size, like CSS
  `font-optical-sizing: auto` (Inter 18px: 363.40 → 357.59px, Chrome
  357.59). An explicitly registered `opsz` is kept; office measures the
  registered instance. `MeasureProfile.opticalSizing`. (aa51c05)
- **Decorating-box rule for mixed-size underline / line-through.**
  `TextRun.decorationFontSize` (set by `@vyaz/converters` from the element
  that turns the decoration on) — Chrome draws a decoration with that
  element's font, so `<u>` at 16px puts one 1px line under nested 48px text
  too. The SVG `browser` preset paints such runs as explicit lines
  (thickness `max(1, floor(box/10))`, underline top `ceil(box/20)` below the
  baseline, line-through per fragment); single-size runs keep native
  `text-decoration` (exact in Chrome, skip-ink included). Ink mismatch
  against Chrome on mixed cases 12–35% → 0.8–15.5%; SVG size: single-size
  unchanged, mixed underline −56 bytes, mixed line-through +85–105. (89df99a)

### Changed

- **`@vyaz/core` is now a `peerDependency`** of `@vyaz/renderer` and
  `@vyaz/converters` (and `@vyaz/renderer` of converters) — install the packages
  together, as the docs already said, so an app has one copy and one font
  registry. **`fontkit` moved from `optionalDependencies` to `dependencies`**: all
  measurement goes through it. (7e07654)

## [0.4.13] - 2026-09-23

`@vyaz/core` 0.4.12 → 0.4.13, `@vyaz/renderer` 0.4.12 → 0.4.13.

Both found by standing up real Node.js and browser test runs alongside
`bun test` (previously the only runtime the suite ever actually ran on) —
see the `test-node`/`test-browser` CI legs.

### Fixed

- **Dual package hazard: font registration silently invisible to the layout
  engine under Node.js.** `@vyaz/core`'s `package.json` "exports" map points
  the `"bun"` condition at live `src/` and the `"node"` condition at
  `dist/` — two different module instances of the same process-global
  `fontMetricsProvider` singleton, depending on which specifier resolved
  which way. Registering a font through one instance while the code under
  test queried the other threw `FontNotFoundError` even though registration
  "succeeded". Only surfaced under Node (Bun's `"bun"` condition made both
  paths converge on `src/` regardless), and only because test helpers mixed
  relative `../src/...` imports with `@vyaz/core` package-specifier imports
  in the same process. Fixed by making every `packages/core/tests/*.test.ts`
  resolve its public `@vyaz/core` symbols (`fontMetricsProvider`,
  `layoutTextFrame`, `FontNotFoundError`, etc.) the same way, consistently.
- **`registerFont(family, 'file://…')` only worked on Bun.** Bun's
  `fetch()` supports the `file:` scheme as a convenience extension; Node's
  (undici-based) `fetch()` throws "not implemented" for it, and no browser
  `fetch()` honours `file:` either (blocked for security) — so this was
  never actually portable despite looking like ordinary URL loading.
  `file://` sources now read via `node:fs` instead of `fetch()` (with the
  module specifier built at runtime so it doesn't get statically bundled
  into the browser build, which doesn't hit this branch — see the CI
  browser leg's bundle-content check).

### Added

- **Cross-runtime CI**: the same `*.test.ts` suite now also runs under Node
  (`vitest run`, against the built `dist/` — `vitest.config.mts` aliases
  `bun:test` → `vitest` so no test file forks between runners) and in a
  real Chromium via Playwright (`e2e/browser-harness.html`, a vanilla
  `<script type="module">` page with no bundler — the third runtime the
  README already claimed to support but never actually tested).
  `make test-node` / `make test-browser`, both folded into `make check`.

`@vyaz/core` 0.4.11 → 0.4.12, `@vyaz/renderer` 0.4.11 → 0.4.12, `@vyaz/converters` 0.1.0 → 0.1.1.

### Added

- **`<hr>` support** — previously dropped entirely at conversion time (never reached the layout
  engine or renderer, including via Markdown `---`). `Paragraph.rule?: { thickness, color }` lays
  out as a content-less paragraph spanning the full available width, painted as a horizontal bar
  (`Line.rule` in the layout result).
- **`<blockquote>` left rule** — the indent bar was missing entirely (indentation + grey text
  only). `ParagraphStyle.leftRule?: { width, color }` is stamped on every laid-out `Line` of the
  paragraph (`Line.leftRule`), so a wrapped quote reads as one continuous bar without the layout
  engine tracking the paragraph's overall bounding box.
- Both painted by `SVGRenderer`'s new `addVerticalRule()` (mirrors the existing
  `addDecorationLine()` used for underline/strikethrough). Playground's editor updated to match.
- 14 new tests (core layout geometry, converters, SVG output).

## [0.4.11] - 2026-09-20

`@vyaz/core` 0.4.10 → 0.4.11, `@vyaz/renderer` 0.4.10 → 0.4.11.

### Fixed

- **`textBox.width` could be dangerously narrow for long kerned lines** — `OFFICE_TEXTBOX_PADDING`
  raised from 0.01 cm (0.2835 pt) to **1 pt**. Root cause: vyaz snaps each glyph's base advance
  to the 1/8 pt grid then adds the kern delta unrounded, while PowerPoint appears to snap the
  shaped advance (base + kern) as a unit. The discrepancy is ±1/32 pt per kerned pair; for
  business-style phrases at 12–16 pt Arial/Calibri up to nine such pairs accumulated in the same
  direction (≈ 0.28 pt total), almost exhausting the old budget. Empirically: 118 tested phrases
  had slack < 0.29 pt, 28 had slack < 0.1 pt, worst case 0.004 pt. 1 pt covers ≤ 32 such pairs.
  `content.width` and the wrap decision are unaffected.

### Added

- **Long-phrase slack regression test** (`office-fit-stress.test.ts`) — eight business phrases
  at Arial 9–16 pt verify that `textBox.width` fits in one line and carries ≥ 0.1 pt margin.
- **`stress.pptx` / `stress.json` regenerated** with the new padding (all 1336 cells).

## [0.4.10] - 2026-09-20

`@vyaz/core` 0.4.9 → 0.4.10, `@vyaz/renderer` 0.4.9 → 0.4.10. `@vyaz/converters`
unchanged at 0.1.0. No engine change over 0.4.9 — the version moves so consumers that
depend on `@vyaz/core` via `file:` (bun copies the package into `node_modules`) reinstall
a copy with 0.4.8's PowerPoint text metrics and 0.4.9's autofit grid; the only
additions are regression cases and tests (below) and a wording change in this changelog.

### Added

- **Fit-box regression cases and tests** for the office width model:
  - `packages/renderers/tests/office-cases/fit-roboto-{11pt,24pt,72pt}` and `…-tight` — six
    golden cases (Roboto fixture, run anywhere). Each pair is one text at the width vyaz reports
    (`textBox.width`: exact width + 0.01 cm; must stay ONE line) and at a width just under the
    lowest one at which real PowerPoint kept it on one line (must wrap to TWO). The windows and
    the per-glyph advances of "To Ta" 72pt come from real PowerPoint exports (see each `_comment`).
  - `packages/core/tests/office-fit-stress.test.ts` — the self-checkable half of the stress deck:
    for Roboto and Inter at the deck's 21 sizes (8 → 120pt) and its string bands, a frame of
    `textBox.width` holds the text on one line without overflow, the padding is added once on
    `textBox.width` only, a frame 0.06pt under the exact width wraps, GPOS-only fonts are never
    kerned, Roboto's exact width sits on the 1/8pt grid, `stress.json`'s expected widths still match
    the engine, and (where Arial is installed) Arial kerns from 12pt and its box holds the text.

## [0.4.9] - 2026-09-20

`@vyaz/core` 0.4.8 → 0.4.9, `@vyaz/renderer` 0.4.8 → 0.4.9. `@vyaz/converters`
unchanged at 0.1.0. Autofit now searches the 1% `fontScale` grid a PowerPoint shape can
store, reports the scale it measured, and measures each candidate at the size that scale
names — a rounded-down probe passes fit checks the named size fails.

### Fixed

- **Autofit could report a scale whose size does not fit** — candidates were laid out
  through `applyScale`, which rounds the scaled size to two decimals: an authored
  13.3333px at 94% was measured as 12.53px (9.3975pt) while the reported 94% means 9.4pt
  (12.53333px). On the office glyph grid the width is a step function of the size, so
  0.003px can decide a wrap: the engine kept one line, reported `scale: 0.94`, the
  consumer wrote `sz="940"`, and PowerPoint wrapped to two lines. Autofit now probes with
  `applyScaleExact` — a candidate is measured at the size it names — which rejects 94% in
  such a case and returns 93%, one line. The winning layout is measured at that same exact
  size, so `result.autofit.scale` names the layout the caller gets back; `applyScale` keeps
  its two-decimal rounding for callers that re-derive a size from the scale.

### Changed

- **Autofit searched a scale PowerPoint cannot store, and reported a rounded copy of
  it** — `layoutTextFrame(..., { autofit })` bisected a continuous scale to a 0.005
  tolerance, returned the layout measured there, and reported
  `Math.round(scale * 100) / 100`, which can round *up* past what fits (`0.996` →
  `1.00`). A shape can only be scaled in whole percents — PowerPoint's
  `a:normAutofit/@fontScale` is an integer percentage — so autofit now bisects that 1%
  grid for the largest whole percent that fits and returns the layout it measured at
  exactly that scale. `result.autofit.scale` is now the applied scale: re-scaling the
  frame by it reproduces the returned content, and the value is one the PPTX can hold.
  Consequences: a result may sit up to one grid step below the old continuous maximum
  (0.4pt on a 40pt run, 0.09pt on a 9.4pt one — PowerPoint's own granularity), and the
  search runs ≤ 7 layouts instead of 24. `autofit: { minFontSize }` rounds its floor
  **up** to the grid, so a clamped layout still respects the minimum — `autofit-option`'s
  20/24 = 0.8333 floor is reported as `0.84` (its assertion was updated).

## [0.4.8] - 2026-09-20

`@vyaz/core` 0.4.7 → 0.4.8, `@vyaz/renderer` 0.4.7 → 0.4.8. `@vyaz/converters`
unchanged at 0.1.0. Refines 0.4.6's "office kerns everything" — measured on
PowerPoint exports, not assumed. Consumers that depend on `@vyaz/core` via `file:`
(bun copies it into `node_modules`) must reinstall to pick this up.

### Fixed

- **`mode: 'office'` measures glyphs the way PowerPoint lays them out** — measured
  on PowerPoint SVG exports of per-glyph highlighted alphabets (Roboto and Times
  New Roman at 72 / 20 / 11pt) and the `kern-context` / `stress` decks:
  1. **1/8 pt glyph grid** — every glyph advance is rounded to the nearest
     0.125pt (all 266 glyphs of both alphabets sat exactly on the grid; only 104
     equal the exact advance). The per-glyph rounding accumulates: it is the
     "Roboto is 0.25–0.66pt wider than its advance sum" residual that made
     zero-slack boxes wrap. New `LayoutOptions.advanceQuantum` (default
     `0.125` in office, none elsewhere, `0` = off). With it vyaz's default width
     lands inside PowerPoint's measured window for Roboto (4/4 rulers), Arial 11pt
     and reproduces Roboto 72pt "To Ta" (184.13 vs 184.125pt).
  2. **Kerning from 12pt, only on fonts with a classic `kern` table** — PowerPoint's default
     `kern="1200"` (Times New Roman: unkerned at 11pt, kerned at 20pt; Arial 9–11pt wraps a box
     sized to its kerned width), and Roboto (GPOS only) is never kerned at 11 / 16 / 20 / 24 /
     72pt ("To"/"Ta" at 72pt: both `T` advances 43.000pt though the font kerns them −3.5 /
     −4.0pt). Kerning values come from GPOS (identical to the `kern` table for Arial, Calibri,
     Times New Roman). `shaping` left unset applies this; an explicit `shaping: true` kerns every
     font at every size, `shaping: false` never kerns; `kernMinSize` moves the threshold.
  3. **`textBox.width` carries 0.01 cm (0.2835pt) of padding in office mode** — the residue PowerPoint
     needs beyond vyaz's measured width: kerned advances aren't reproduced to the last 0.1pt (short
     strings such as "Ta yo" in Arial 36 / 72pt, Calibri 16pt, Times New Roman 16pt wrapped in a box
     of exactly the kerned width; 0.01 cm closed them). Added ONCE to the widest line, on
     `textBox.width` only — `content.width` and the wrap decision are exact. New
     `LayoutOptions.textBoxPadding` (default `0.2835` in office, `0` elsewhere).
  Office-cases goldens shifted (`UPDATE=1`); wrap points of all five cases still equal
  the PowerPoint references. See `scripts/office-metrics/RESULTS.md` "Glyph advances".
- **`textBox.width` and `content.width` round UP to 0.01pt** (were nearest) — a
  box sized exactly to the measured width could come out a hair narrower after the
  consumer's own rounding (PowerPoint boxes are whole EMU; 1/8pt = 1587.5 EMU) and
  PowerPoint then wrapped the last word. Multi-column `content.width` is unchanged.

### Added

- **PowerPoint calibration tooling** (`scripts/office-metrics/`): `gen-glyph-alphabet.ts` (every
  glyph its own coloured run → per-glyph advances from the SVG export), `gen-kern-context.ts`
  (`kern-context.pptx`: kern pair in different contexts + the wrap diagnostic slides) and
  `gen-stress.ts` (30 slides × 8×6, 12 fonts, 8 → 120pt, regular / bold / italic; 1336 boxes sized to
  vyaz's width — any box that wraps in PowerPoint is a bug). Removed: the hand-fitted
  `font-metrics.pptx` oracle deck with its `parse-pptx.ts` / `report.ts` / `report.md`. All
  PowerPoint-side steps are manual (export to SVG); method and results in `RESULTS.md`
  "Glyph advances".

## [0.4.7] - 2026-09-18

`@vyaz/core` 0.4.6 → 0.4.7, `@vyaz/renderer` 0.4.6 → 0.4.7. `@vyaz/converters`
unchanged at 0.1.0.

### Fixed

- **`overflowWrap` now defaults to CSS `'normal'`, not a forced grapheme
  break** — a `<Text>`/paragraph with a single short unbreakable word (e.g.
  `"Hi"`) measured under an intrinsic-width (min-content) probe came out
  narrower than the word's own natural width: the vendored line-breaker
  (`@chenglou/pretext`) hardcodes `overflow-wrap: break-word`
  unconditionally, with no option to disable it. Any word wider than the
  available width got sliced at grapheme boundaries — in both `mode:
  'office'` and `'browser'`, for a single word and for each word of a
  multi-word phrase alike. `ParagraphStyle.overflowWrap` (previously a
  no-op) now actually gates this: `'normal'` (the default, matching real
  browsers/PowerPoint) lets an atomic word overflow the line instead;
  explicit `'break-word'`/`'anywhere'` restore the old fallback. Patches
  `layout.js`/`rich-inline.js` (vendored, anchored in `vendor-pretext.ts` so
  the patch survives re-vendoring — see `VENDOR.json`). Also fixes a
  cache-correctness bug this surfaced: `ParagraphLayoutEngine`'s
  prepared-line LRU cache didn't key on `overflowWrap`, so two paragraphs
  with identical text/font but different `overflowWrap` could share a stale
  cached result.

## [0.4.6] - 2026-09-17

`@vyaz/core` 0.4.5 → 0.4.6, `@vyaz/renderer` 0.4.5 → 0.4.6. `@vyaz/converters`
unchanged at 0.1.0.

### Fixed

- **`mode: 'office'` baseline ratio at `lineHeight === 1` is
  `(typoAscFrac + winAscFrac) / 2`, not a single font ratio** — corrects
  0.4.5's fix, which used the font's own `typoAscFrac` alone. A 4-font corpus
  (Roboto/Arial/Unifont/Times New Roman × 11 sizes) showed even Roboto (whose
  `typoAscFrac` is exactly the old flat `0.75`) measured off that value —
  the averaged ratio fits all three "normal" fonts within ~1%. New
  `FontMetrics.winAscFrac` / `useTypoMetrics` fields. Fonts with OS/2
  `fsSelection.useTypoMetrics` set (Unifont, the one such font tested) fall
  back to the flat `0.75`. See `scripts/office-metrics/RESULTS.md`.
- **`mode: 'office'` width measurement defaults to shaped (kerned)** —
  `LayoutOptions.shaping` used to default to `false` (plain per-code-point
  advance sum) for every mode; real PowerPoint applies GPOS kerning, so
  `content.width` / `textBox.width` could be measurably narrower than what
  PowerPoint actually needs (e.g. Roboto `"Short line here."` 18pt: 119.87pt
  unshaped vs 120.15pt shaped — Arial has zero kern pairs for that string, so
  it never showed the gap). Usually inside a layout's slack and invisible,
  but decisive at zero slack — a shape sized exactly to `content.width`
  (a real "shrink shape to fit text" pattern) could wrap in PowerPoint when
  vyaz predicted one line. `shaping` now defaults to `true` when
  `mode: 'office'` (`false` elsewhere, unchanged); pass it explicitly to
  override either way. Not a no-op — office-cases goldens with kerned runs
  shifted (sub-point) and needed `UPDATE=1`. See
  `scripts/office-metrics/RESULTS.md` "`shaping` now defaults to `true` for
  `mode: 'office'`".

## [0.4.5] - 2026-09-17

`@vyaz/core` 0.4.4 → 0.4.5, `@vyaz/renderer` 0.4.4 → 0.4.5. `@vyaz/converters`
unchanged at 0.1.0.

### Fixed

- **`mode: 'office'` baseline ratio at `lineHeight === 1`** — was a flat `0.75`
  (`OFFICE_BASELINE_RATIO`), calibrated on Roboto (whose OS/2
  `typoAscender/(typoAscender−typoDescender)` is exactly 0.75 by coincidence).
  Real PowerPoint measurably tracks `(typoAscFrac + winAscFrac) / 2` of the
  dominant run's own font at spcPct = 100 % — neither ratio alone (checked
  across Roboto/Arial/Times New Roman/Unifont, see
  `scripts/office-metrics/RESULTS.md` "OFFICE_BASELINE_RATIO at spcPct = 100 %
  is `(typoAscFrac + winAscFrac) / 2`"). New `FontMetrics.winAscFrac` /
  `useTypoMetrics` fields (threaded from `FontEngine.ts`'s OS/2 table) join
  the existing `typoAscFrac`. Falls back to the flat `0.75` when the OS/2
  table is missing, the font sets `fsSelection.useTypoMetrics` (only Unifont
  measured so far, not enough to derive its own rule), or `lineHeight !== 1`.
  **Not a no-op for Roboto** — office-cases goldens at spcPct = 100 % shifted
  (up to ~0.45pt per baseline) and needed `UPDATE=1` + review.

## [0.4.4] - 2026-09-10

`@vyaz/core` 0.4.3 → 0.4.4, `@vyaz/renderer` 0.4.3 → 0.4.4. `@vyaz/converters`
unchanged at 0.1.0.

### Added

- **`TextFrameLayoutResult.textBox`** — a `{ x, y, width, height }` box that
  hugs the text, next to the existing `content` (the CSS box: every line's full
  `lineHeight` box plus padding). `textBox` keeps the same top / left / right
  but drops the bottom to the **last line's baseline + real font descent**, so a
  `lineHeight` > 1 no longer trails empty space after the text
  (`content.height − textBox.height` — ~0.5 pt at 18 pt / spacing 1.0, ~6 pt at
  spacing 2.0). Output-format generators use it directly for frame sizing (PDF,
  and PPTX when PowerPoint's own autofit trims) instead of re-deriving the
  trailing leading from font metrics. `scripts/office-metrics/RESULTS.md` +
  `textframe-fit-run.ts` / `gen-textframe-fit.py` are the round-trip harness
  that checks vyaz's box against PowerPoint's. (`a34c97e`)

## [0.4.3] - 2026-09-10

`@vyaz/core` 0.4.2 → 0.4.3, `@vyaz/renderer` 0.4.2 → 0.4.3. `@vyaz/converters`
unchanged at 0.1.0.

### Changed

- **`mode: 'office'` line box is now `1.20 × fontSize`, font-independent**
  (`OFFICE_LINE_BOX_RATIO` in `PositioningEngine`), replacing
  `winAscent + winDescent` (= `1.294 × fontSize` for Roboto, an Arial-fitted
  `× 1.078`). PowerPoint's own SVG exports put the line pitch at exactly
  `spcPct × 1.20 × fontSize` for Roboto, and `scripts/office-metrics/report.md`
  measures the same 1.20 box for Great Vibes (win ratio 1.75) — no fontkit
  metric yields 1.20 for both, so it is a measured constant. Office line height
  and frame bbox drop ~7.8 % for Roboto/Inter-class fonts (e.g. −0.13 cm per
  line at 40 pt) and now match PowerPoint's pitch to <0.1 pt and its frame
  height exactly on the single-paragraph `office-cases` (`line-spacing-100 /
  150 / 200`). This closes the base-constant half of the
  [Roadmap](ROADMAP.md) "office line-box model" item; the cross-line
  `0.25·H(prev)+0.75·H(cur)` seam now falls out of the box + 0.75 baseline for
  free. Still open: PowerPoint word-wraps large runs more eagerly (the `mixed`
  case), and one paragraph seam is grid-snapped ~0.9 pt. (`f26dd7a`)

## [0.4.2] - 2026-09-10

`@vyaz/core` 0.4.1 → 0.4.2, `@vyaz/renderer` 0.4.1 → 0.4.2. `@vyaz/converters`
unchanged at 0.1.0.

### Changed

- **`mode: 'office'` baseline placement** — the office line baseline is now
  `0.75 × lineBox` from the box top (`OFFICE_BASELINE_RATIO` in
  `PositioningEngine`), on **every** line. 0.4.1 only lifted 0.75 of the *extra*
  leading above `round(ascent)`, so at `spcPct` 1.0 (no extra leading) the
  baseline stayed at `round(ascent)`. PowerPoint's SVG exports put it at
  `0.75 × box` regardless of spacing; the single-spaced baseline moves up
  ~0.5 px at 18 pt. Pitch and box height are unchanged from 0.4.1. Goldens in
  `packages/renderers/tests/office-cases/` regenerated; `office-cases/MIGRATION.md`
  §7 M2 updated. 0.75 == Roboto's `typoAscender / (typoAscender − typoDescender)`
  — see [Roadmap](ROADMAP.md) "office line-box model" for the base-constant
  (~1.20) piece still open. (`48c6be6`)

## [0.4.1] - 2026-09-10

`@vyaz/core` 0.4.0 → 0.4.1, `@vyaz/renderer` 0.4.0 → 0.4.1. `@vyaz/converters`
unchanged at 0.1.0.

### Fixed

- **`mode: 'office'` ignored the paragraph line-spacing multiplier** — the
  office (DrawingML) line-box branch in `PositioningEngine` used `winAscent +
  winDescent` verbatim and never read `style.lineHeight`
  (`<a:lnSpc><a:spcPct>`), so PowerPoint content set to 1.5 / 2.0 line spacing
  rendered single-spaced. The line box now scales linearly with
  `style.lineHeight` and the extra leading sits ~0.75 above the baseline, which
  matches PowerPoint's own SVG exports; `spcPct` 1.0 output is byte-identical to
  before. New golden corpus `packages/renderers/tests/office-cases/` with the
  PowerPoint exports as oracle (`scripts/office-metrics/gen-line-spacing.py`),
  core cover in `layout-mode.test.ts`, and analysis in
  `office-cases/MIGRATION.md`. The base constant (1.294 for Roboto vs
  PowerPoint's font-independent ~1.20) and the cross-line / paragraph-seam
  leading split are still open — see [Roadmap](ROADMAP.md) "office line-box
  model". (`4e23250`)

- **Stray underline under the first glyph when a paragraph has a `<a href>`** —
  the `browser`/`preserve` SVG preset wrapped a link run as
  `<a href><text x="0"><tspan x="…" text-decoration="underline">`. Chrome draws
  a spurious underline tick at the x origin of an `<a>`-wrapped `<text x="0">`,
  which landed under the paragraph's first character. The linked `<text>` is now
  anchored at the run's real x. (`3957522`)

- **Docs API reference 404s** — `/api/references/<pkg>/src/classes|interfaces|functions/`
  links 404'd two ways at once: VitePress's `base` was being prepended a
  second time on top of a hardcoded `/vyaz` prefix (`/vyaz/vyaz/...`), and
  separately `typedoc-plugin-markdown` never emits an index page for those
  category directories — only per-symbol files live there, so the links were
  dead even with the base fixed. Dropped the double base and removed the
  category links, keeping `Package index` (already lists every symbol with a
  direct link). (`7cc6dbe`, `7fd7093`)

### CI

- Added a `CI` workflow (bun test + build + `make smoke` + browser-bundle
  check) on every push to `main` and every PR. Fixed the `Makefile` package
  list, still on the pre-rename `renderer` / `html` names, so `make smoke` /
  `make check` run again.

### Docs

- Converter sample headings no longer use the `→` arrow (`Typography & HTML to SVG`).
- Top nav trimmed to Guide / Playground / Converter / API, each a dropdown;
  Tables and Cases moved under Guide/Playground. Sidebar still lists every
  page. (`b208621`, `6588282`)
- Converter page opens straight into HTML or Markdown mode via
  `?format=html|markdown` from the nav. (`b208621`)
- Mode/Cases `<select>` toolbar controls had lost their border and arrow to
  VitePress's base CSS reset and read as plain text — gave them a visible
  dropdown affordance. (`b208621`)
- New logo (transparent background), home hero image, page footer.
  (`b208621`, `6588282`, `413b46c`)

## [0.4.0] - 2026-09-05

`@vyaz/core` 0.3.0 → 0.4.0, `@vyaz/renderer` 0.3.0 → 0.4.0, `@vyaz/converters`
**first release** at 0.1.0.

### Added

- **`TextRun.data`** — an open-ended metadata bag on `TextRun` the layout
  engine itself never reads, modelled on unist's `data` node field. First
  consumer: `@vyaz/converters` now carries `<a href="...">` into
  `TextRun.data.href` (only `http:`/`https:`/`mailto:`/`tel:` and
  relative/fragment URLs — anything else, e.g. `javascript:`, is dropped with
  a new `link-href-unsafe` warning), and `@vyaz/renderer`'s `browser`/
  `preserve` SVG presets wrap the linked run's `<text>` in a real `<a href>`.
  `flat`/`glyph` ignore it. (`74c4c57`)
- **`@vyaz/converters`: `markdownToTextFrame()`** — Markdown through the same
  pipeline as HTML (`marked` → the existing `htmlToTextFrame`). (`4574e8d`)

### Changed

- `packages/html` renamed to `packages/converters` (`@vyaz/converters`);
  `packages/renderer` dir renamed to `renderers`. No API change. (`174ebb3`)
