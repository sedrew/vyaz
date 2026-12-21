# @vyaz/converters

Convert a **formatted-HTML fragment** (or **Markdown**) into a
[`@vyaz/core`](../core) `TextFrame`.

Rich-text editor output, CMS bodies, email HTML → positioned lines → SVG. It is a
*text importer*, **not a web-page renderer**: no box model, no CSS cascade from
`<style>`/classes. Every simplification and every dropped element is reported.

```bash
bun add @vyaz/converters @vyaz/core @vyaz/renderer
# or from JSR (https://jsr.io/@vyaz)
npx jsr add @vyaz/converters @vyaz/core @vyaz/renderer    # npm / Node; bunx jsr add … for Bun
deno add jsr:@vyaz/converters jsr:@vyaz/core jsr:@vyaz/renderer
```

`@vyaz/core` and `@vyaz/renderer` are **peer dependencies** — install them
alongside, so your app has one copy of each. Upgrading from an earlier version:
see the [upgrade guide](https://sedrew.github.io/vyaz/guide/migration).

```ts
import { htmlToTextFrame } from '@vyaz/converters'
import { layoutTextFrame } from '@vyaz/core'
import { renderToSVG } from '@vyaz/renderer'

const { frame, inlineBoxes, warnings, dropped } = htmlToTextFrame(html, { width: 600 })

const svg = renderToSVG(layoutTextFrame(frame), { preset: 'browser', inlineBoxes })
```

`html` may be a **string**, a `Document`, or an `Element`. A string needs a DOM:
the global `DOMParser` (browsers), otherwise pass `options.parse`:

```ts
import { parseHTML } from 'linkedom'
htmlToTextFrame(html, { parse: (h) => parseHTML(`<!doctype html><html><body>${h}</body></html>`).document })
```

## Options

| option | default | |
|---|---|---|
| `width` / `wrap` / `mode` | – / `true` / `'browser'` | forwarded to `TextFrame` |
| `baseFont` | `{ family: 'Arial', size: 16 }` | root run style |
| `monospaceFamily` | `'monospace'` | `code` / `kbd` / `samp` / `pre` |
| `linkColor` | `'#0645ad'` | `<a>` colour (also underlined) |
| `headingScale` | `{h1:2,h2:1.5,h3:1.25,h4:1.1,h5:1,h6:0.9}` | × `baseFont.size`, + bold + spacing |
| `hardBreak` | `'newline'` | `<br>` → `\n` in one paragraph; `'paragraph'` ends the paragraph (a list item's continuation gets no marker) |
| `onUnsupported` | `'drop'` | `'drop'` \| `'placeholder'` \| `'throw'` |
| `images` | `'embed'` | built-in `<img>` encoding — `'embed'` (self-contained) \| `'link'` (`<image href="src">` verbatim). See **Images** below |
| `resolveStyle(el)` | – | your own CSS (classes / `<style>`) → `Partial<TextRun>` |
| `resolveImage(el)` | – | `<img>` takeover, checked before `images` → `{ width, height, svg }`, or `undefined` to fall through |
| `parse(html)` | – | HTML-string parser when there is no `DOMParser` |
| `lang` | `'en'` | quote marks for `<q>` when no ancestor has `lang` |
| `details` | `'as-is'` | closed `<details>` shows only its summary, as a browser does; `'expand'` shows the body |
| `maxTableDepth` | `8` | a `<table>` nested deeper is flattened to text rows (`table-depth-exceeded`) |
| `inlineSvg` | `'sanitize'` | inline `<svg>` → sanitized inline box; `'drop'` records it in `dropped[]` |
| `controls` | `'svg'` | form controls, `meter` / `progress`, `fieldset`, the `details` triangle and task-list boxes: `'svg'` draws them like Chrome (see **Form controls** below); `'glyph'` — the text forms (☐ ☑ ○ ◉ ▾ ▸, values, `[Submit]`, plain bars, an indented `fieldset`) |

### Fonts must line up with the paint target

Every family name the converter emits (`baseFont.family`, `monospaceFamily`,
anything from `style="font-family:…"`) must be registered with
`fontMetricsProvider` **and** resolve to the *same* font wherever the SVG is
finally painted. The CSS generics (`monospace`, `serif`, `sans-serif`) are a
trap: a browser paints `<text font-family="monospace">` with the OS mono font
regardless of any `@font-face`, so if the engine measured it as something else,
following runs drift. Point `monospaceFamily` at a concrete family you control.

## Coverage

Try it live: [Converter → All HTML tags](https://sedrew.github.io/vyaz/converter?sample=tags)
(HTML and Markdown versions of every group below).

Every element of the HTML Living Standard maps to one of these. Elements
whose rendering is not their text (form controls, media, embeds) fall back
to text with a warning rather than disappearing.

| group | elements | how |
|---|---|---|
| text blocks | `p`, `h1`–`h6`, `blockquote`, `pre`, `address`, `legend`, `figcaption`, `dt`/`dd`, `hr` | paragraph styles (heading scale, indents, left rule, `whiteSpace: 'pre'`) |
| containers | `div`, `section`, `article`, `nav`, `aside`, `header`, `footer`, `main`, `hgroup`, `search`, `form`, `dl`, `body` | transparent; `align="…"` applies |
| containers with style | `center` (centred), `figure` (40 px indents) | paragraph style of the content |
| lists | `ul`, `ol`, `menu`, `dir`, `li` | `listStyle` with `level`; `ol start` / `type`, `li value`, `ul type`; GFM task lists → a checkbox in the marker zone |
| inline style | `strong`/`b`, `em`/`i`/`cite`/`dfn`/`var`, `u`/`ins`, `s`/`strike`/`del`, `sup`, `sub`, `small`, `big`, `mark`, `code`/`kbd`/`samp`/`tt`, `font` (`color`/`face`/`size`), `span` + `style=""` | run style |
| inline semantics | `a` (`data.href`), `abbr`/`acronym`/`dfn` (`data.title`), `time` (`data.datetime`), `data` (`data.value`), `q` (quotes by `lang`, nested level alternates), `nobr` (no-break spaces), `wbr` (U+200B), `label`, `output`, `button`, `slot`, custom elements | run text / `TextRun.data` |
| bidi | `bdi`, `bdo`, any `dir="…"` on inline content | Unicode isolates / overrides in the text (the paint target applies them) |
| ruby | `ruby`, `rb`, `rt`, `rp`, `rtc` | annotation inline after its base, smaller, in parentheses (`ruby-inline`) |
| disclosure | `details`/`summary`, `dialog` | summary led by a disclosure triangle; closed body hidden (`details-collapsed`); closed `dialog` dropped |
| form controls | `input` (every type), `select`, `textarea`, `button`, `fieldset`/`legend` | drawn like Chrome as inline boxes (`form-control-static`); `input type=image` as an image — see **Form controls** |
| graphics | `img`, `picture` (its `img`), `svg` (sanitized), `meter`, `progress` (drawn like Chrome), `table` | inline boxes |
| media / embeds | `video` (poster), `audio`, `object` (`image/*` data), `canvas`, `iframe`, `embed`, `frame`, `applet` | poster → fallback content → `[tag: title]` link placeholder (`embed-as-placeholder`) |
| other | `math` | plain text, annotations skipped (`mathml-as-text`) |
| preformatted (obsolete) | `listing`, `xmp`, `plaintext` | as `pre` |
| dropped (`dropped[]`) | `script`, `style`, `noscript`, `template`, `head`/`title`/`meta`/`link`/`base`, `datalist`, stray `option`/`source`/`track`/`param`/table parts, `map`/`area`, `frameset`, closed `dialog`, empty `canvas`; unknown non-custom tags per `onUnsupported` | — |

Not mapped: CSS from `<style>`/classes (use `resolveStyle`), `<ol reversed>`
(counts up, warning), block-level `dir="rtl"` (the model has frame-level
direction only).

Decorations record their *decorating box*: the element that turns on an
underline / line-through (`u`, `ins`, `a`, `s`, `del`, `text-decoration`)
stores its own font size in `TextRun.decorationFontSize`, which nested runs
inherit (an outer box wins; `text-decoration: none` clears it). The SVG
`browser` preset uses it to draw the line the way Chrome does when the
decorated text mixes sizes.

### Form controls

With `controls: 'svg'` (the default) form controls are inline boxes drawn
after Chrome's default (light, "Fluent") controls. Sizes are Chrome's at a
16 px font and scale with the run's font size; text inside a control uses
the run's family at 0.833 em (Chrome's 13.333 px), and the box sits on the
baseline where Chrome puts it.

| element | drawn as |
|---|---|
| checkbox / radio | 13 px box / circle, UA margins, accent `#0075ff` when checked, grey when `disabled` |
| text-like `input` (text, email, password, number, search, url, tel…) | 7 px × `size` (default 20) + 13 px wide, 21 px tall, 1 px `#767676` border, value inside (clipped), grey placeholder, password masked |
| date / datetime-local / month / week / time | a text field with the value or Chrome's en-US format hint and a calendar / clock icon |
| `select` | 19 px bordered box as wide as the widest option, the chosen option and Chrome's chevron inside |
| `textarea` | `cols` × 0.6 em + 22 px by `rows` × 15 px + 6 px, text inside (wrapped at `cols`, clipped), resize grip |
| `button`, `input` submit / reset / button / file | `#efefef` face, 1 px border, 3 px corners, label inside; file adds "No file chosen" |
| range | 129 × 16 px track filled to a 15 px accent thumb |
| color | 50 × 27 px button with the colour swatch |
| `progress` | 10 em × 1 em, a 0.5 em pill track (`#efefef`, `#b2b2b2` border), accent fill; indeterminate = a frozen frame of Chrome's animation (an accent segment at 64–84 %) |
| `meter` | 5 em × 1 em pill, `#cacaca` border, fill `#107c10` / `#ffb900` / `#d83b01` by the value's region |
| `fieldset` / `legend` | a 2 px groove border around the content (padding 0.35em 0.75em 0.625em), the legend in a gap of the top border; laid out and rendered during conversion like a `table` (one inline-box paragraph), so it needs a registered font — otherwise the indented form with `fieldset-render-failed` |
| `details` triangle, task-list box | as Chrome's disclosure marker / a checkbox hanging into the list's marker zone |

Labels are Chrome's en-US ones ("Submit", "Reset", "Choose File", date
hints). Not drawn: focus rings, hover / pressed states, the `number`
spinner (Chrome shows it only on hover), an open `select` list, scrollbars.

`controls: 'glyph'` keeps the text forms: ☐ ☑ ○ ◉ ▾ ▸ (the font must have
them), values and placeholders as text, `[Submit]`, plain bars for `meter`
/ `progress` and an indented `fieldset` with a left rule. The quote marks of
the languages you convert must be in the font either way.

### Inline SVG

An inline `<svg>` becomes an inline box after a strict allowlist pass:
drawing elements (`g`, `path`, `rect`, `circle`, `text`, gradients,
`clipPath`, `mask`, `marker`, `use`, …) and presentation attributes only.
Removed, with an `svg-sanitized` warning: `script`, `style`,
`foreignObject`, animation (`set`/`animate*`), `image`, nested `svg`,
`on*` handlers, and every reference that is not a same-fragment `#id`
(`href`, `url(…)`); `<a>` is unwrapped. `id`s are prefixed per box, so two
SVGs never collide. Size: `width`/`height`, else the `viewBox`, else
300 × 150.

### Links

`<a href="…">` keeps its `href` — carried on `TextRun.data.href` (a small,
open-ended metadata bag the layout engine itself never interprets — see
`@vyaz/core`'s `TextRun.data`). `@vyaz/renderer`'s `browser`/`preserve`
presets wrap the run's painted output in a real `<a href="…">`, clickable
when the SVG is inlined directly in an HTML page (not via `<img src>` or a
data-URI — SVG rendered that way paints links but they aren't interactive).
`flat`/`glyph` ignore it entirely. Only `http:`/`https:`/`mailto:`/`tel:`
schemes and relative/fragment URLs are carried through; anything else
(`javascript:`, `data:`, …) is dropped with a `link-href-unsafe` warning —
this is untrusted input by design, and an SVG `<a href="javascript:…">` is a
known XSS vector.

### Images

`<img>` becomes an inline-box widget: the layout reserves a `width` × `height`
box and `@vyaz/renderer` splices an `<image>` fragment (from `inlineBoxes[id]`)
into it — same mechanism as `table`.

- **`resolveImage(el)`** runs first. Return `{ width, height, svg }` to own the
  image outright (e.g. fetch the bytes yourself and hand back a `data:` URI);
  return `undefined` to fall through to the built-in handler.
- **`images: 'embed'`** (default) aims for a self-contained SVG. A `data:` src is
  spliced in as-is. A remote src *can't* be fetched synchronously here, so it is
  linked (`<image href="…">`) and an `img-remote-not-embedded` warning is
  emitted — pre-resolve it in `resolveImage` to truly inline the bytes.
- **`images: 'link'`** emits `<image href="src">` verbatim for every source, no
  warning.
- **Size** comes from the `width`/`height` attributes; with neither, a `data:`
  image is sniffed (PNG / GIF / JPEG / SVG). If no size can be found the image
  is dropped and its `alt` text kept as a plain run.
- **Unsafe** `src` schemes — `javascript:`, non-image `data:`, `blob:` — are
  dropped with an `img-src-unsafe` warning (untrusted input; an
  `<image href="javascript:…">` in SVG is an XSS vector).

### Tables

`<table>` converts to a `@vyaz/core` `TableFrame` and is laid out + rendered
to SVG *during* conversion (not deferred like the rest of the document), then
spliced into the surrounding text flow as an inline-box widget — the same
mechanism `img` and inline `svg` use. `<thead>`/`<tbody>`/
`<tfoot>` collapse to rows; `<th>` cells get header shading; `colspan`/
`rowspan` map to `TableCell.colSpan`/`rowSpan`; `<caption>` becomes a bold
paragraph above the table. A `<table>` nested inside a cell converts too
(recursively, through the same inline-box path); CSS-driven column/row sizing
does not convert. See [`@vyaz/core`'s Tables guide](https://sedrew.github.io/vyaz/guide/tables)
for what the underlying `TableFrame` grid supports beyond what HTML maps to.

Full plan and phase list: [`PLAN.md`](./PLAN.md).

## Markdown

`markdownToTextFrame(markdown, options)` — same result shape as
`htmlToTextFrame`, same `options` (plus one `markdown: { gfm?, breaks? }`
sub-object). It parses Markdown to an HTML string with
[`marked`](https://www.npmjs.com/package/marked) (CommonMark + GFM by
default — tables, strikethrough, task lists, autolinks) and hands that
string to `htmlToTextFrame`. No separate walker: every HTML feature above
(tables, links, formatting) works here for free, and stays in sync as the
HTML side grows.

```ts
import { markdownToTextFrame } from '@vyaz/converters'

const { frame, inlineBoxes } = markdownToTextFrame(`
# Report

A paragraph with **bold** and a [link](https://example.com).

| Metric | Value |
|---|---|
| Uptime | 99.9% |
`, { width: 600 })
```

Raw HTML embedded in the Markdown source (CommonMark explicitly allows
this — an inline `<span style="…">`, a block-level `<table>`) converts too,
with no special handling: `marked` preserves it verbatim in its HTML output,
which then flows through `htmlToTextFrame` like any other HTML.

| option | default | |
|---|---|---|
| `markdown.gfm` | `true` | GitHub Flavored Markdown (tables, strikethrough, task lists, autolinks) |
| `markdown.breaks` | `false` | a single `\n` in a paragraph → `<br>` (GitHub-comment style) instead of a space (CommonMark default) |
