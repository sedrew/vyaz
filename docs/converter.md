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
  unordered lists (nesting, `type`, `start`, `value`, GFM task lists → ☐ / ☑),
  `blockquote`, `pre`, `dl`, `figure`, `fieldset`, `details` / `summary`,
  `table` (`colspan`/`rowspan`, `<caption>`, header shading), inline `style=""`.
- **Drawn into an SVG box:** `img`, `picture`, inline `svg` (strict
  sanitizer), `meter`, `progress`, `video` poster, `hr`.
- **Text fallback, with a warning:** form controls (value, ☐ / ☑, selected
  option), `audio` / `video` / `object` / `canvas` fallback content,
  `iframe` / `embed` as a link placeholder, `ruby` inline, `math` as text.
- **Dropped** (listed under the result): `script`, `<style>` and class-based
  CSS, `template`, head elements, closed `dialog`, `position` / `flex` /
  `grid` / `float`.

Everything simplified or removed is reported in the panel beneath the SVG.

</details>
