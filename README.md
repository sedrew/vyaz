<p align="center">
  <img src=".github/assets/logo.png" alt="Vyaz" width="160" height="160">
</p>

<h1 align="center">Vyaz</h1>

<p align="center">
  Rich&#8209;text layout engine — TypeScript, isomorphic (browser + Bun/Node.js), sub&#8209;point font metrics.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@vyaz/core"><img src="https://img.shields.io/npm/v/@vyaz/core?label=%40vyaz%2Fcore" alt="@vyaz/core on npm"></a>
  <a href="https://www.npmjs.com/package/@vyaz/renderer"><img src="https://img.shields.io/npm/v/@vyaz/renderer?label=%40vyaz%2Frenderer" alt="@vyaz/renderer on npm"></a>
  <a href="https://www.npmjs.com/package/@vyaz/converters"><img src="https://img.shields.io/npm/v/@vyaz/converters?label=%40vyaz%2Fconverters" alt="@vyaz/converters on npm"></a>
</p>

<p align="center">
  <a href="https://sedrew.github.io/vyaz/playground">Playground</a> ·
  <a href="https://sedrew.github.io/vyaz/cases">Cases</a> ·
  <a href="https://sedrew.github.io/vyaz/">Docs</a>
</p>

---

Vyaz computes line positions, baseline offsets, and glyph advances for styled
text — not a rendering engine. Output is a structured layout result (lines,
spans, metrics) that `@vyaz/renderer` turns into SVG. It supports both a
CSS&#8209;Text line box and an Office (PowerPoint / DrawingML) line box, each
calibrated against its respective oracle.

The engine works on a **TextFrame → Paragraph → TextRun** hierarchy, following
W3C CSS Text and CSS Inline Layout.

One of the first pure&#8209;JS text layout engines with a real golden corpus:
line breaking and positioning are covered by **1,200+ tests** (run on Bun and on
Node against the built packages, plus a real&#8209;Chromium run in CI) and **420+
golden SVG snapshots** across the four presets. Text widths are checked against a
frozen headless&#8209;Chrome oracle, and `office` mode against measurements taken
from real PowerPoint exports (`scripts/office-metrics/`).

The name is **Vyaz** ([Вязь](https://en.wikipedia.org/wiki/Vyaz_(Cyrillic_calligraphy)))
— an ornate Cyrillic lettering style of Old Slavic origin, where letters are
bound tightly into a single decorative band.

## Packages

| Package | Description |
|---|---|
| **@vyaz/core** | Layout engine — text-frame, paragraph & table (`TableFrame`) layout, font metrics, autofit, compiler |
| **@vyaz/renderer** | SVG renderer for the layout output — text and tables |
| **@vyaz/converters** | Converts a formatted-HTML fragment or Markdown to a `TextFrame` (inline formatting, lists, tables, links, images as inline boxes) |

The interactive **Playground** (Tiptap editor → live SVG), the HTML → SVG
**Converter**, and the **Cases** explorer (browse the golden corpus) live in
the docs site under `docs/`.

## Install

```bash
bun add @vyaz/core @vyaz/renderer
# converting HTML? add @vyaz/converters too
```

Install them **together**: `@vyaz/renderer` and `@vyaz/converters` declare
`@vyaz/core` as a peer dependency, so an app has exactly one copy of it — and
therefore one font registry (`fontMetricsProvider`) shared by layout, the renderer's
`registerFont` and the converters.

### From JSR

The same packages, same versions, are on [JSR](https://jsr.io/@vyaz) as TypeScript
sources:

```bash
npx jsr add @vyaz/core @vyaz/renderer      # npm / Node
bunx jsr add @vyaz/core @vyaz/renderer     # Bun
deno add jsr:@vyaz/core jsr:@vyaz/renderer # Deno
```

Imports stay `@vyaz/core` / `@vyaz/renderer` / `@vyaz/converters`. Take all of
them from one registry: a JSR `@vyaz/renderer` depends on the JSR `@vyaz/core`,
so mixing in the npm `@vyaz/core` would load two copies of the font registry.

Upgrading from an earlier version? The [upgrade guide](https://sedrew.github.io/vyaz/guide/migration)
lists, per version, what can break your code, what changes in the layout and
what to re-check.

## Quick start

```ts
import { layoutTextFrame } from '@vyaz/core'
import { renderToSVG } from '@vyaz/renderer'
import type { TextFrame } from '@vyaz/core'

const frame: TextFrame = {
  width: 400,
  wrap: true,
  paragraphs: [
    {
      style: { alignment: 'left', lineHeight: 1.4, spaceBefore: 0, spaceAfter: 0 },
      children: [
        { text: 'Hello, ', fontFamily: 'Inter', fontSize: 16, fontWeight: 'normal', fontStyle: 'normal', color: '#111' },
        { text: 'Vyaz!', fontFamily: 'Inter', fontSize: 16, fontWeight: 'bold', fontStyle: 'normal', color: '#111' },
      ],
    },
  ],
}

const result = layoutTextFrame(frame)
const svg = renderToSVG(result, { preset: 'browser' })
```

Register fonts before laying out (see [Fonts](#fonts)). Running in a browser?
The [Browser usage](https://sedrew.github.io/vyaz/guide/browser) guide covers the
one thing you have to get right (fonts go to the engine *and* `document.fonts`).

## Features

- **Text-frame layout** — multi-paragraph frames, padding, wrapping, vertical alignment
- **Rich runs** — bold, italic, size, colour, background, letter-spacing, sub/superscript, text-transform, underline, strikethrough
- **Alignment** — left / center / right / justify, per paragraph
- **Line breaking** — soft & hard breaks, `white-space` (`normal` `nowrap` `pre` `pre-line` `pre-wrap`)
- **Lists** — bullet & numbered, nesting (numbering runs on past nested items, like PowerPoint and CSS counters), `outside` / `inside` markers, custom bullet char, roman/alpha formats
- **Multi-column** — `balance` (default) or `auto` fill
- **Autofit** — one proportional scale so the content fits the frame (`{ autofit: … }`), searched on PowerPoint's 1% `fontScale` grid and reported as the scale the layout was measured at
- **Metric modes** — `browser` (CSS/Chrome line box) and `office` (PowerPoint / DrawingML) as a per-layout option
- **Chrome line box** (`mode: 'browser'`) — CSS inline boxes on Blink's 1/64px LayoutUnit grid, negative half-leading, collapsing paragraph margins, `font-optical-sizing: auto` for variable fonts; matches a frozen headless-Chromium oracle exactly (height, baseline, line pitch)
- **PowerPoint text metrics** (`mode: 'office'`) — 1.20 line box with the baseline at the font's win-ascent share, glyph advances on PowerPoint's 1/8pt grid, kerning from 12pt on fonts with a `kern` table (Roboto / Inter never), and `textBox.width` carries 1 pt of padding so a shape sized to it doesn't wrap the last word; opt-outs `advanceQuantum`, `shaping`, `kernMinSize`, `textBoxPadding`. Justify, list markers and numbering, indents, underline / strikethrough geometry, super / subscript and whitespace follow PowerPoint, checked box by box against PowerPoint for Mac (`scripts/office-metrics/`)
- **Font fallback** — `fontFamily: string | string[]` with `onMissingFont: 'throw' | 'substitute'`
- **Shaping** — opt-in `{ shaping: true }` measures through fontkit's OpenType layout (GPOS kerning + GSUB ligatures); against a frozen Chrome oracle, string widths on the bundled test fonts agree within 0.5 px (in practice ~0.01 px) for Latin / Cyrillic / Greek; known gap: Inter digits next to `.` and `,`, which fontkit over-kerns by a few px
- **SVG output** — four presets: `flat`, `browser`, `preserve`, `glyph`; CSS or XML style attributes; debug overlays
- **Pure JS** — the measurement path is fontkit-only; no canvas or native addon required
- **Tables** — `TableFrame` grid layout: measured columns/rows, `colSpan`/`rowSpan`
  (including `colSpan: 'auto'`), per-side borders with dash patterns and rounded
  corners, `before`/`after` decorative slots, nested tables, `renderTableToSVG` —
  see the [Tables guide](https://sedrew.github.io/vyaz/guide/tables)

## Benchmark

`bun run bench` — a `TextFrame` of N styled runs (~50 runs/paragraph, width 800,
wrapping), Unifont from the test fixture. `min` of N iterations, median of 4
runs (every table in this section, 2026-12-18, 0.7.1):

| runs | layout (cold) | layout (warm cache) | render → SVG |
|---:|---:|---:|---:|
| 1,000 | 0.52 ms | 0.44 ms | 0.90 ms |
| 10,000 | 5.0 ms | 5.1 ms | 6.4 ms |
| 100,000 | 53 ms | 50 ms | 55 ms |
| 1,000,000 | 0.56 s | 0.65 s | 1.07 s |

≈ **1.8M styled runs/second** laid out cold, ≈ 2M warm.
`bench/BASELINE.txt` holds reference numbers — re-run and diff after touching the
layout hot path. `bench/PRETEXT-1.0.txt` compares vendored pretext 0.0.8 and 1.0.0
on one machine: layout 13–58 % faster. `bench/0.7.1.txt` compares 0.7.0 and
0.7.1: layout another 19–41 % faster on these benches, up to 3× on a deck of
small office text boxes, same output. SVG render is about 3× faster than in 0.6
with byte-identical output (see the [changelog](CHANGELOG.md)).

`bun run bench:tables` — `layoutTableFrame` + `renderTableToSVG` on an R×C
multiplication-table grid, center-aligned, Unifont. Configurable via env vars
(`BENCH_ROWS`, `BENCH_COLS`, `BENCH_OUT` to also write the SVG):

| grid (rows×cols) | cells | layout | render |
|---:|---:|---:|---:|
| 11×11 | 121 | 18.4 ms | 2.3 ms |
| 51×51 | 2,601 | 46.0 ms | 11.5 ms |
| 101×101 | 10,201 | 91.9 ms | 38.9 ms |

`bun run bench:resize` — re-layout cost when only `width` changes (a
drag-resize), same frame reused each step so the prepare-cache should hit
every time — vs. a `cold` (unique-content) baseline at the same size, for
both `TextFrame` and `TableFrame`:

| size | min/step (resize) | cold (fresh) | cold/min |
|---|---:|---:|---:|
| 10,000 runs (text) | 5.3 ms | 5.7 ms | 1.1× |
| 100,000 runs (text) | 51.7 ms | 60.4 ms | 1.2× |
| 50×50 table (2,601 cells) | 7.4 ms | 9.6 ms | 1.3× |
| 100×100 table (10,201 cells) | 39.3 ms | 43.8 ms | 1.1× |

The prepare-cache's win here is modest — most of a resize's cost is line
re-breaking and (for tables) the two-pass column/row re-measurement, neither
of which is cached across calls.

Column/row sizing is two `layoutTextFrame` passes per cell — algorithmically
linear in total cell content; see [`bench/table-throughput.ts`](bench/table-throughput.ts).

### vs. Satori & vs. @react-pdf/textkit

Two different jobs, same shared word/style generator so all three engines see
identical content — `bun run bench:satori` times the full pipeline (parse +
layout + serialize to SVG); `bun run bench:textkit` times layout only
(textkit has no HTML input or SVG output, so there's no full-pipeline number
to compare it on):

| | 50 words | 500 words | 2,000 words | 10,000 words |
|---|---:|---:|---:|---:|
| vs. Satori (full pipeline) | 10.2× | 24.1× | 32.9× | 38.3× |
| vs. textkit (layout only) | 8.6× | 14.1× | 18.8× | 21.3× |

Exact ms and output-size figures, plus what each number actually includes:
[`bench/README.md`](bench/README.md#vs-satori--vs-react-pdftextkit).

## API

### `layoutTextFrame(frame, options?)`

```ts
import { layoutTextFrame } from '@vyaz/core'

const result = layoutTextFrame(frame, {
  mode: 'office',                   // 'browser' (default) | 'office'
  shaping: true,                    // measure with GPOS kerning + GSUB ligatures
  autofit: { minFontSize: 10 },     // true | { minFontSize? }
  onMissingFont: 'substitute',      // 'throw' (default) | 'substitute'
  glyphAdvances: true,              // fill Span.glyphAdvances (glyph preset / hit-testing)
  units: 'px',                      // 'pt' (default) | 'px' — unit of the office defaults, see below
  overflowWrap: 'break-word',       // default for paragraphs without their own; 'normal' if unset
})
```

`mode: 'office'` defaults are PowerPoint constants in **points**: a 1/8 pt glyph
grid (`advanceQuantum: 0.125`), kerning from 12 pt (`kernMinSize: 12`) and 1 pt
of `textBoxPadding`. Layout itself has no unit — it works in whatever unit your
sizes are in. If you lay out in CSS px, pass `units: 'px'` so the defaults
become 1/6 px, 16 px and 4/3 px; explicit values are never converted.

`overflowWrap: 'break-word'` breaks a word wider than the box at the last
grapheme that fits; with `mode: 'office'` that reproduces PowerPoint's line
breaks. It stays opt-in because it also splits words under an intrinsic-width
probe (`width: 1e-3`).

A paragraph with no runs takes its height from `Paragraph.endRunStyle`
(DrawingML `a:endParaRPr`: `fontSize`, optionally `fontFamily` / weight /
style) — otherwise `DEFAULT_TEXT_STYLE.fontSize`. In office mode it also sizes
the empty line after a final `\n`.

The result:

```ts
interface LayoutResult {
  lines: Line[]
  content:  { width: number; height: number }        // intrinsic text bbox
  frame:    { width?: number; height?: number }       // as given on the input
  overflow: { horizontal: boolean; vertical: boolean }
  fit:      { horizontal: 'frame' | 'content'; vertical: 'frame' | 'content' }
  autofit?: { scale: number; clampedToMin: boolean }  // when autofit ran
  warnings?: LayoutWarning[]                           // font fallback / substitution
}
```

### `createLayoutEngine(options?)`

`layoutTextFrame` uses a shared engine with a bounded prepared-line cache. For
isolation (per document / per request), an explicit cache bound, or the ability
to drop the cache:

```ts
import { createLayoutEngine } from '@vyaz/core'

const engine = createLayoutEngine({ cache: { max: 1024 } })
const result = engine.layout(frame, { mode: 'browser' })
engine.clearCache()
```

### `renderToSVG(input, options?)`

```ts
import { renderToSVG } from '@vyaz/renderer'

// recommended — canvas size / sizing derived from the result
renderToSVG(result, { preset: 'preserve', style: 'css' })

// low-level — you supply width / height / sizing
renderToSVG(result.lines, {
  sizing: { horizontal: 'frame', vertical: 'content' },
  width: 400,
  preset: 'flat',
})
```

Presets: `flat` (one `<text>` per run), `browser` (`<tspan>` per run),
`preserve` (adds `textLength` so the browser stretches text to the engine's
metrics), `glyph` (per-glyph `x`).

### Autofit primitives (low-level)

```ts
import { applyScale, findScale } from '@vyaz/core'
```

Prefer the `{ autofit }` layout option above; these stay for manual control.

### `layoutTableFrame(table, options?)` / `renderTableToSVG(result, options?)`

```ts
import { layoutTableFrame } from '@vyaz/core'
import { renderTableToSVG } from '@vyaz/renderer'
import type { TableFrame } from '@vyaz/core'

const cell = (text: string) => ({
  content: {
    wrap: true,
    paragraphs: [{
      style: { alignment: 'left', lineHeight: 1.3, spaceBefore: 0, spaceAfter: 0 },
      children: [{ type: 'text', text, fontFamily: 'Inter', fontSize: 14, fontWeight: 'normal', fontStyle: 'normal', color: '#111' }],
    }],
  },
})

const table: TableFrame = {
  defaultCellStyle: { paddings: 8, borderWidths: 1, borderColors: '#ccc' },
  rows: [
    { style: { bgColor: '#eee' }, cells: [cell('Name'), cell('Qty')] },
    { cells: [cell('Widget'), cell('3')] },
  ],
}

const svg = renderTableToSVG(layoutTableFrame(table), { preset: 'browser' })
```

Column widths and row heights are measured from cell content (each cell's own
`TextFrame` laid out like any other text box) unless `columnWidths`/
`rowHeights`/`width`/`height` override them. `colSpan`/`rowSpan` (including
`colSpan: 'auto'` for a ragged row's last cell), per-side borders (solid,
dashed via `borderPatterns`/`borderShapes`, rounded via `rx`/`ry`),
`before`/`after` decorative slots, and nesting a `TableFrame` inside a cell
are all supported — full reference in the [Tables guide](https://sedrew.github.io/vyaz/guide/tables).

`layoutTableFrame(table, options)` forwards the text options (`glyphAdvances`,
`shaping`, `kernMinSize`, `advanceQuantum`, `textBoxPadding`,
`markMissingGlyphs`, `units`, `overflowWrap`) to every cell, so cell text
measures exactly like a text frame. `cellBorders: 'overlay'` switches to
PowerPoint's border model — the border is drawn on the cell edge and the text
is placed by the padding (cell margins) alone; the default `'inset'` keeps
the CSS border-box model, where the border pushes the content in.
`TableCellStyle.slots: 'reserve'` (+ `slotGap`) makes room for the
`before` / `after` slots instead of painting them over the text.

## Fonts

Fonts must be registered before layout. Measurement is fontkit-only.

```ts
import { fontMetricsProvider, getFontBuffer } from '@vyaz/core'

// Node.js
import { readFileSync } from 'node:fs'
await fontMetricsProvider.registerFont('Inter', { weight: 'bold', style: 'normal' },
  readFileSync('/path/to/Inter-Bold.otf'))

// Browser
await fontMetricsProvider.registerFont('Inter', {},
  await getFontBuffer('https://example.com/Inter.woff2'))
```

For a variable font, pass `variation` to pin an instance:

```ts
await fontMetricsProvider.registerFont('Inter', { weight: '700', variation: { wght: 700 } }, bytes)
```

An `opsz` axis you leave out of `variation` follows the font size in `browser`
mode (`opsz = clamp(fontSize)`, like CSS `font-optical-sizing: auto`); pin
`opsz` to opt out.

Node.js can discover system fonts via `SystemFontRegistry` (imports `node:fs`,
so it is excluded from the browser bundle).

## Roadmap

See [ROADMAP.md](ROADMAP.md) — shaping by default, per-glyph font fallback,
RTL / BiDi, vertical writing modes, and more.

## Development

```bash
bun install
bun test packages   # unit + golden-corpus tests (Bun, against src/)
bun run build && npm run test:node   # the same tests on Node, against dist/
npm run test:browser                 # real Chromium (Playwright)
bun run bench       # layout + render throughput, 100 … 1,000,000 runs
```

Some tests are calibrated against the real **Arial** (its `kern` table, and the
default font of `DEFAULT_TEXT_STYLE`). It is found in the system fonts; where it
is missing (a bare Linux box) those suites are skipped and the rest run on a
stand-in, so the run stays green. CI installs it
(`scripts/ci/install-arial.sh`) and sets `VYAZ_REQUIRE_ARIAL=1`, which turns a
missing Arial into a failure instead of a skip.

## Acknowledgements

Vyaz is inspired by two open-source projects. Thanks to their authors:

- **[pretext](https://github.com/chenglou/pretext)** — line breaking and text
  segmentation, vendored into `@vyaz/core` (MIT). It carries line-break and
  grapheme data ported from Chromium, WebKit, ICU and ICU4X; their notices
  (BSD, Unicode-3.0, ICU) are in `packages/core/src/vendor/pretext/LICENSE`.
- **[svg-table](https://github.com/wootra/svg-table)** — the `TableFrame` table
  API is modelled on `svg-table-core`.

## License

MIT
