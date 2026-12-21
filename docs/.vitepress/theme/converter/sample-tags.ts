/**
 * sample-tags.ts — the "All HTML tags" input for the Converter page: one
 * section per group of elements that convert beyond plain formatted text
 * (quotes by language, legacy tags, disclosure, task lists, form controls,
 * meter / progress, media fallbacks, sanitized inline SVG, a table nested
 * past the depth cap). Synthetic text only.
 *
 * The page converts it with `maxTableDepth: 2` (see TAGS_OPTIONS) so the
 * third nesting level shows the flattened fallback.
 */

/** Converter options this sample is meant to be seen with. */
export const TAGS_OPTIONS = { maxTableDepth: 2 } as const

const SVG_CHART = `<svg width="120" height="48" viewBox="0 0 120 48" onload="alert(1)">
  <script>alert('never runs')</script>
  <defs><linearGradient id="bar"><stop offset="0" stop-color="#4f8ef7"/><stop offset="1" stop-color="#1a56c4"/></linearGradient></defs>
  <rect x="4" y="28" width="20" height="16" fill="url(#bar)"/>
  <rect x="32" y="18" width="20" height="26" fill="url(#bar)"/>
  <rect x="60" y="8" width="20" height="36" fill="url(#bar)"/>
  <rect x="88" y="14" width="20" height="30" fill="url(#bar)" onclick="steal()"/>
  <foreignObject width="120" height="48"><div>dropped</div></foreignObject>
</svg>`

export const TAGS_HTML = `<h2>Text semantics</h2>
<p>Quotes follow the language:
<q>English <q>nested</q></q>,
<span lang="ru"><q>русский <q>вложенный</q></q></span>,
<span lang="de"><q>Deutsch <q>innen</q></q></span>,
<span lang="fr"><q>français</q></span>.</p>

<p>Edits: <ins>inserted</ins> and <del>deleted</del>.
Legacy <font color="#b03060" face="Inter" size="5">font</font> still works,
and so do <big>big</big>, <tt>tt</tt> and <strike>strike</strike>.
<abbr title="Scalable Vector Graphics">SVG</abbr>,
<time datetime="2026-03-01">March 1st</time> and
<data value="42">forty-two</data> keep their machine values as run data.</p>

<p>Ruby: <ruby>Vyaz<rp>(</rp><rt>ornate script</rt><rp>)</rp></ruby>.
Bidi: user <bdi>Ada</bdi> wrote <bdo dir="rtl">backwards</bdo>.
A long<wbr>compound<wbr>word breaks at <code>&lt;wbr&gt;</code>;
<nobr>never split these words</nobr>.</p>

<center>A centred line from &lt;center&gt;</center>

<h2>Blocks</h2>
<dl>
  <dt>TextFrame</dt><dd>The root container.</dd>
  <dt>TextRun</dt><dd>A styled inline fragment.</dd>
</dl>

<figure>
  <p>Figure content is indented like a browser's 40 px margin.</p>
  <figcaption>Figure 1 — a caption</figcaption>
</figure>

<details open>
  <summary>Open details</summary>
  <p>The body of an open element is shown.</p>
</details>
<details>
  <summary>Closed details</summary>
  <p>Hidden, as in a browser.</p>
</details>

<h2>Task list</h2>
<ul>
  <li><input type="checkbox" checked> Write the converter</li>
  <li><input type="checkbox" checked> Add tests</li>
  <li><input type="checkbox"> Ship it</li>
</ul>

<h2>Forms</h2>
<fieldset>
  <legend>Account</legend>
  <p><label>Name <input value="Ada Lovelace"></label></p>
  <p><label>Email <input type="email" placeholder="name@example.com"></label></p>
  <p><label>Password <input type="password" value="secret"></label></p>
  <p><input type="checkbox" checked> Remember me
     <input type="radio" name="plan" checked> Free
     <input type="radio" name="plan"> Pro</p>
  <p>Plan <select><option>Monthly</option><option selected>Yearly</option></select></p>
  <p><textarea>Notes go here</textarea></p>
  <p><input type="submit" value="Save"> <button>Cancel</button></p>
</fieldset>

<p>Disk <meter value="0.35">35%</meter> healthy,
<meter min="0" max="100" low="30" high="70" optimum="80" value="55">55</meter> so-so,
<meter min="0" max="100" low="30" high="70" optimum="80" value="12">12</meter> low.</p>
<p>Upload <progress value="70" max="100">70%</progress>
pending <progress></progress></p>

<h2>Media and SVG</h2>
<p>A video with a poster:
<video poster="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='54'%3E%3Crect width='96' height='54' fill='%23222'/%3E%3Cpath d='M40 15 L62 27 L40 39 Z' fill='%23fff'/%3E%3C/svg%3E" width="96" height="54" src="clip.mp4"></video>
one without: <video src="https://example.com/media/intro.mp4"></video></p>
<p>An embedded map: <iframe src="https://example.com/map" title="Office map"></iframe></p>
<p>Inline SVG, sanitized (script, handlers and foreignObject removed):
${SVG_CHART}</p>

<h2>Nested tables past the depth limit</h2>
<table>
  <tr><th>Level 1</th><td>
    <table>
      <tr><th>Level 2</th><td>
        <table><tr><td>Level 3</td><td>flattened to text</td></tr></table>
      </td></tr>
    </table>
  </td></tr>
</table>
`

/**
 * The same tour in Markdown. Task lists and tables are native GFM; the
 * elements Markdown has no syntax for are raw HTML, which CommonMark allows
 * and which converts like any other HTML.
 */
export const TAGS_MARKDOWN = `## Text semantics

Quotes follow the language: <q>English <q>nested</q></q>,
<span lang="ru"><q>русский</q></span>, <span lang="de"><q>Deutsch</q></span>,
<span lang="fr"><q>français</q></span>.

Edits: <ins>inserted</ins> and ~~deleted~~. Legacy
<font color="#b03060" size="5">font</font> still works.
<abbr title="Scalable Vector Graphics">SVG</abbr> keeps its title.

Ruby: <ruby>Vyaz<rp>(</rp><rt>ornate script</rt><rp>)</rp></ruby>.
Bidi: user <bdi>Ada</bdi> wrote <bdo dir="rtl">backwards</bdo>.

## Blocks

<dl><dt>TextFrame</dt><dd>The root container.</dd></dl>

<figure><p>Indented figure content.</p><figcaption>Figure 1 — a caption</figcaption></figure>

<details open><summary>Open details</summary><p>Shown.</p></details>
<details><summary>Closed details</summary><p>Hidden.</p></details>

## Task list

- [x] Write the converter
- [x] Add tests
- [ ] Ship it

## Forms

<fieldset><legend>Account</legend>
<p>Name <input value="Ada Lovelace"> · <input type="checkbox" checked> Remember me ·
Plan <select><option>Monthly</option><option selected>Yearly</option></select></p>
</fieldset>

Disk <meter value="0.35"></meter> · upload <progress value="70" max="100"></progress>

## Media and SVG

A video without a poster: <video src="https://example.com/media/intro.mp4"></video>,
a map: <iframe src="https://example.com/map" title="Office map"></iframe>.

Inline SVG, sanitized: ${SVG_CHART.replace(/\n\s*/g, '')}

## Nested tables past the depth limit

<table><tr><th>Level 1</th><td><table><tr><th>Level 2</th><td><table><tr><td>Level 3</td><td>flattened to text</td></tr></table></td></tr></table></td></tr></table>
`
