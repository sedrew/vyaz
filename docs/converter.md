---
title: HTML → SVG
aside: false
outline: false
---

# HTML → SVG

Paste a formatted-HTML fragment on top; [`@vyaz/converters`](https://github.com/sedrew/vyaz/tree/main/packages/converters)
converts it to a `TextFrame`, the engine lays it out, and the renderer produces
the SVG below. Switch the **Code / Preview** tabs to compare your source with how
a browser renders it. Debug overlays are off — the <kbd>debug</kbd> menu turns
them on. **Download SVG** saves a self-contained file with fonts inlined.
The **Example** menu switches between a basic sample and
[**All HTML tags**](/converter?sample=tags): quotes by language, ruby, bidi,
`details`, task lists, form controls, `meter` / `progress`, media fallbacks,
sanitized inline SVG and a table nested past `maxTableDepth`, in HTML and in
Markdown.

<ClientOnly>
  <Converter />
</ClientOnly>

<details>
<summary><strong>Limitations</strong> — this is a formatted-text tool, not a web-page renderer</summary>

Every element of the HTML Living Standard has a mapping; the full table is in
the [package README](https://github.com/sedrew/vyaz/tree/main/packages/converters#coverage).

- **Works:** headings, paragraphs, `strong` / `em` / `u` / `s` / `sup` / `sub` /
  `small` / `big` / `mark` / `code`, legacy `font` / `center` / `align`, links
  (`href` kept), `q` with quote marks by `lang`, `abbr` / `time` / `data`
  (values kept as run data), `bdi` / `bdo` / `dir`, `wbr`, `nobr`, ordered and
  unordered lists (nesting, `type`, `start`, `value`, GFM task lists),
  `blockquote`, `pre`, `dl`, `figure`, `fieldset`, `details` / `summary`,
  `table` (`colspan`/`rowspan`, `<caption>`, header shading), inline `style=""`.
- **Drawn into an SVG box:** `img`, `picture`, inline `svg` (strict
  sanitizer), `video` poster, `hr`, and — drawn like Chrome's — every form
  control (`input` types, `select`, `textarea`, `button`), `meter`,
  `progress` and `fieldset` / `legend`.
- **Text fallback, with a warning:** `audio` / `video` / `object` / `canvas` fallback content,
  `iframe` / `embed` as a link placeholder, `ruby` inline, `math` as text.
- **Dropped** (listed under the result): `script`, `<style>` and class-based
  CSS, `template`, head elements, closed `dialog`, `position` / `flex` /
  `grid` / `float`.

Everything simplified or removed is reported in the panel beneath the SVG.

</details>

## Options

`htmlToTextFrame(html, options)` and `markdownToTextFrame(markdown, options)`
take the same options:

| option | default | |
|---|---|---|
| `width` / `wrap` / `mode` | – / `true` / `'browser'` | forwarded to `TextFrame` |
| `baseFont` | `{ family: 'Arial', size: 16 }` | root run style |
| `monospaceFamily` | `'monospace'` | `code` / `kbd` / `samp` / `pre` — use a concrete family |
| `linkColor` | `'#0645ad'` | `<a>` colour (also underlined) |
| `headingScale` | `{ h1: 2, h2: 1.5, h3: 1.25, h4: 1.1, h5: 1, h6: 0.9 }` | × `baseFont.size` |
| `hardBreak` | `'newline'` | `<br>` → `\n` in one paragraph; `'paragraph'` ends the paragraph (a list item's continuation gets no marker) |
| `lang` | `'en'` | quote marks for `<q>` when no ancestor has `lang` |
| `details` | `'as-is'` | a closed `<details>` shows only its summary; `'expand'` shows the body |
| `maxTableDepth` | `8` | a `<table>` nested deeper becomes text rows (`a \| b`) |
| `inlineSvg` | `'sanitize'` | inline `<svg>` → inline box after a strict allowlist; `'drop'` drops it |
| `controls` | `'svg'` | form controls (every `input` type, `select`, `textarea`, `button`), `meter` / `progress`, `fieldset` / `legend`, the `details` triangle and task-list boxes: `'svg'` draws them like Chrome; `'glyph'` — text forms (☐ ☑ ○ ◉ ▾ ▸, values, `[Submit]`) |
| `onUnsupported` | `'drop'` | unknown non-custom tags: `'drop'` \| `'placeholder'` \| `'throw'` |
| `images` | `'embed'` | `<img>` encoding: `'embed'` \| `'link'` |
| `resolveStyle(el)` / `resolveImage(el)` | – | your own CSS / image handling |
| `parse(html)` | – | HTML parser when there is no `DOMParser` |
| `markdown` | `{ gfm: true, breaks: false }` | Markdown only |

The full tag-by-tag coverage table is in the
[package README](https://github.com/sedrew/vyaz/tree/main/packages/converters#coverage).
