/**
 * tags.test.ts — HTML elements beyond the core text set: semantics mapped onto
 * style / markers / indents / quotes, and text fallbacks for elements the
 * model can't draw (form controls, media, embeds, MathML).
 */
import { describe, test, expect, beforeAll } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fontMetricsProvider } from '@vyaz/core';
import { convert, convertMd, text } from './helpers.ts';
import { convert as convertRaw } from './helpers.ts';

// Tables are laid out during conversion, so their font must be registered.
beforeAll(async () => {
  const fp = resolve(dirname(fileURLToPath(import.meta.url)), '../../core/tests/fixtures/unifont-17.0.05.otf');
  await fontMetricsProvider.registerFont('Unifont', { weight: 'normal', style: 'normal' }, readFileSync(fp));
});
const T = { baseFont: { family: 'Unifont' } };

const paras = (html: string, opts = {}) => convert(html, opts).frame.paragraphs;
const one = (html: string, opts = {}) => paras(html, opts)[0];
const run = (p: { children: { text: string }[] }, t: string) => p.children.find((r) => r.text === t)! as any;

describe('<q> quote marks by language', () => {
  test('default en, nested level alternates', () => {
    expect(text(one('<p><q>a <q>b</q> c</q></p>'))).toBe('“a ‘b’ c”');
  });
  test('lang from an ancestor', () => {
    expect(text(one('<p lang="ru"><q>а <q>б</q></q></p>'))).toBe('«а „б“»');
    expect(text(one('<p><q lang="de-AT">x</q></p>'))).toBe('„x“');
    expect(text(one('<p lang="fr"><q>x <q>y</q></q></p>'))).toBe('«x “y”»');
  });
  test('options.lang is the fallback, unknown languages use en', () => {
    expect(text(one('<p><q>x</q></p>', { lang: 'ja' }))).toBe('「x」');
    expect(text(one('<p lang="xx"><q>x</q></p>'))).toBe('“x”');
  });
});

describe('phrasing semantics', () => {
  test('cite / dfn / var italic, samp / kbd / tt monospace', () => {
    const p = one('<p><cite>c</cite> <dfn>d</dfn> <var>v</var> <samp>s</samp> <kbd>k</kbd> <tt>t</tt></p>', { monospaceFamily: 'Mono' });
    for (const t of ['c', 'd', 'v']) expect(run(p, t).fontStyle).toBe('italic');
    for (const t of ['s', 'k', 't']) expect(run(p, t).fontFamily).toBe('Mono');
  });
  test('time / data keep their machine value as TextRun.data', () => {
    const p = one('<p><time datetime="2026-01-02">Jan 2</time> <data value="42">forty-two</data></p>');
    expect(run(p, 'Jan 2').data).toEqual({ datetime: '2026-01-02' });
    expect(run(p, 'forty-two').data).toEqual({ value: '42' });
  });
  test('acronym / dfn title → data.title', () => {
    const p = one('<p><acronym title="A">x</acronym> <dfn title="D">y</dfn></p>');
    expect(run(p, 'x').data).toEqual({ title: 'A' });
    expect(run(p, 'y').data).toEqual({ title: 'D' });
  });
  test('runs with different data are not merged', () => {
    const p = one('<p><a href="/a">a</a><a href="/b">b</a></p>');
    expect(p.children.map((r) => r.data?.href)).toEqual(['/a', '/b']);
  });
  test('ins / del / s / strike', () => {
    const p = one('<p><ins>i</ins> <del>d</del> <strike>s</strike></p>');
    expect(run(p, 'i').underline).toBe(true);
    expect(run(p, 'd').strikethrough).toBe(true);
    expect(run(p, 's').strikethrough).toBe(true);
  });
  test('wbr → zero-width space (break opportunity)', () => {
    expect(text(one('<p>long<wbr>word</p>'))).toBe('long\u200Bword');
  });
  test('&shy; survives as U+00AD', () => {
    expect(text(one('<p>hy&shy;phen</p>'))).toBe('hy\u00ADphen');
  });
  test('nobr → no-break spaces', () => {
    expect(text(one('<p>a b <nobr>c d e</nobr> f</p>'))).toBe('a b c\u00A0d\u00A0e f');
  });
  test('label / output / slot / blink are transparent spans', () => {
    expect(text(one('<p><label>L</label> <output>5</output> <slot>s</slot> <blink>b</blink></p>'))).toBe('L 5 s b');
  });
  test('custom element → inline span with a warning, not dropped', () => {
    const r = convert('<p>a <my-badge>new</my-badge> b</p>');
    expect(text(r.frame.paragraphs[0])).toBe('a new b');
    expect(r.dropped).toEqual([]);
    expect(r.warnings.some((w) => w.code === 'custom-element-as-span')).toBe(true);
  });
});

describe('bidi', () => {
  test('bdi → first-strong isolate', () => {
    expect(text(one('<p>a <bdi>b</bdi></p>'))).toBe('a \u2068b\u2069');
  });
  test('bdo dir → override', () => {
    expect(text(one('<p><bdo dir="rtl">ab</bdo></p>'))).toBe('\u202Eab\u202C');
    expect(text(one('<p><bdo dir="ltr">ab</bdo></p>'))).toBe('\u202Dab\u202C');
  });
  test('dir on an inline element → isolate', () => {
    expect(text(one('<p><span dir="rtl">x</span><span dir="ltr">y</span><span dir="auto">z</span></p>'))).toBe('\u2067x\u2069\u2066y\u2069\u2068z\u2069');
  });
});

describe('ruby', () => {
  test('with <rp>: base (annotation), annotation smaller', () => {
    const p = one('<p style="font-size:20px"><ruby>漢<rp>(</rp><rt>kan</rt><rp>)</rp></ruby></p>');
    expect(text(p)).toBe('漢(kan)');
    expect(run(p, 'kan').fontSize).toBe(12);
  });
  test('without <rp>: parentheses added, one warning', () => {
    const r = convert('<p><ruby>A<rt>a</rt>B<rt>b</rt></ruby></p>');
    expect(text(r.frame.paragraphs[0])).toBe('A(a)B(b)');
    expect(r.warnings.filter((w) => w.code === 'ruby-inline')).toHaveLength(1);
  });
});

describe('legacy presentational elements', () => {
  test('font color / face / size', () => {
    const p = one('<p><font color="ff0000" face="Georgia, serif" size="5">x</font><font size="+1">y</font><font size="1" color="navy">z</font></p>');
    expect(run(p, 'x')).toMatchObject({ color: '#ff0000', fontFamily: 'Georgia', fontSize: 24 });
    expect(run(p, 'y').fontSize).toBe(18);
    expect(run(p, 'z')).toMatchObject({ color: 'navy', fontSize: 10 });
  });
  test('font size scales with baseFont', () => {
    expect(run(one('<p><font size="7">x</font></p>', { baseFont: { size: 8 } }), 'x').fontSize).toBe(24);
  });
  test('big', () => {
    expect(run(one('<p><big>x</big></p>'), 'x').fontSize).toBeCloseTo(19.2);
  });
  test('center → centred paragraphs', () => {
    const ps = paras('<center><p>a</p>b</center>');
    expect(ps.map((p) => p.style.alignment)).toEqual(['center', 'center']);
  });
  test('align attribute on blocks', () => {
    expect(one('<p align="right">x</p>').style.alignment).toBe('right');
    expect(one('<div align="center"><h2>x</h2></div>').style.alignment).toBe('center');
    expect(one('<h2 align="center">x</h2>').style.alignment).toBe('center');
  });
  test('listing / xmp / plaintext → pre', () => {
    for (const tag of ['listing', 'xmp']) {
      const p = one(`<${tag}>a  b</${tag}>`, { monospaceFamily: 'Mono' });
      expect(p.style.whiteSpace).toBe('pre');
      expect(text(p)).toBe('a  b');
    }
  });
  test('dir list → bullets', () => {
    expect(one('<dir><li>a</li></dir>').style.listStyle?.type).toBe('bullet');
  });
});

describe('grouping / sectioning', () => {
  test('section / article / nav / aside / header / footer / main / search are transparent', () => {
    const ps = paras('<header>h</header><nav>n</nav><main><article><section>s</section></article></main><aside>a</aside><search>q</search><footer>f</footer>');
    expect(ps.map(text)).toEqual(['h', 'n', 's', 'a', 'q', 'f']);
  });
  test('figure indents its content, figcaption centred and small', () => {
    const ps = paras('<figure><p>body</p><figcaption>cap</figcaption></figure>');
    expect(ps[0].style.leftIndent).toBe(40);
    expect(ps[0].style.rightIndent).toBe(40);
    expect(ps[1].style.alignment).toBe('center');
  });
  test('dl / dt / dd without a lossy warning', () => {
    const r = convert('<dl><dt>T</dt><dd>D</dd></dl>');
    expect(r.frame.paragraphs[0].children[0].fontWeight).toBe('bold');
    expect(r.frame.paragraphs[1].style.leftIndent).toBe(32);
    expect(r.warnings).toEqual([]);
  });
  test('address italic', () => {
    expect(one('<address>x</address>').children[0].fontStyle).toBe('italic');
  });
});

describe('details / summary / dialog', () => {
  test('closed details: summary with ▸, body hidden with a warning', () => {
    const r = convert('<details><summary>More</summary><p>hidden</p></details>', { controls: 'glyph' });
    expect(r.frame.paragraphs.map(text)).toEqual(['▸ More']);
    expect(r.warnings.some((w) => w.code === 'details-collapsed')).toBe(true);
  });
  test('open details: ▾ and the body, not indented (as in a browser)', () => {
    const ps = paras('<details open><summary>More</summary><p>shown</p></details>', { controls: 'glyph' });
    expect(ps.map(text)).toEqual(['▾ More', 'shown']);
    expect(ps[1].style.leftIndent).toBeUndefined();
  });
  test("details: 'expand' opens a closed element; no summary → 'Details'", () => {
    expect(paras('<details>body</details>', { details: 'expand', controls: 'glyph' }).map(text)).toEqual(['▾ Details', 'body']);
  });
  test('dialog: open shown, closed dropped', () => {
    const r = convert('<dialog open>a</dialog><dialog>b</dialog>');
    expect(r.frame.paragraphs.map(text)).toEqual(['a']);
    expect(r.dropped.map((d) => d.tag)).toEqual(['dialog']);
  });
});

describe('lists', () => {
  test('ol type → numberFormat, li value → startNumber, ul type → bulletChar', () => {
    const ps = paras('<ol type="I"><li>a</li><li value="10">b</li><li>c</li></ol><ul type="square"><li>d</li></ul>');
    expect(ps[0].style.listStyle?.numberFormat).toBe('upper-roman');
    expect(ps.slice(1, 3).map((p) => p.style.listStyle?.startNumber)).toEqual([10, 11]);
    expect(ps[3].style.listStyle?.bulletChar).toBe('▪');
  });
  test('ol reversed warns', () => {
    expect(convert('<ol reversed><li>a</li></ol>').warnings.some((w) => w.code === 'ol-reversed-unsupported')).toBe(true);
  });
  test('task list (HTML): checkbox replaces the bullet', () => {
    const ps = paras('<ul><li><input type="checkbox"> todo</li><li><input type="checkbox" checked> done</li><li>plain</li></ul>', { controls: 'glyph' });
    expect(ps.map((p) => p.style.listStyle?.bulletChar)).toEqual(['☐', '☑', undefined]);
    expect(ps.map(text)).toEqual(['todo', 'done', 'plain']);
  });
  test('task list (GFM Markdown), tight and loose', () => {
    const tight = convertMd('- [ ] a\n- [x] b\n', { controls: 'glyph' }).frame.paragraphs;
    expect(tight.map((p) => p.style.listStyle?.bulletChar)).toEqual(['☐', '☑']);
    expect(tight.map(text)).toEqual(['a', 'b']);
    const loose = convertMd('- [x] a\n\n- [ ] b\n', { controls: 'glyph' }).frame.paragraphs;
    expect(loose.map((p) => p.style.listStyle?.bulletChar)).toEqual(['☑', '☐']);
  });
  test('a checkbox in an ordered item stays inline', () => {
    expect(text(one('<ol><li><input type="checkbox" checked> x</li></ol>', { controls: 'glyph' }))).toBe('☑ x');
  });
});

describe('form controls → static text', () => {
  test('input types', () => {
    const p = one('<p><input type="checkbox">|<input type="radio" checked>|<input value="hello">|<input placeholder="ph">|<input type="password" value="abc">|<input type="submit">|<input type="button" value="Go">|<input type="hidden" value="secret"></p>', { controls: 'glyph' });
    expect(text(p)).toBe('☐|◉|hello|ph|•••|[Submit]|[Go]|');
    expect(run(p, 'ph').color).toBe('#757575');
  });
  test('select shows the selected option, textarea its text', () => {
    expect(text(one('<p><select><option>a</option><option selected>b</option></select></p>', { controls: 'glyph' }))).toBe('b ▾');
    expect(text(one('<p><select><option>first</option></select></p>', { controls: 'glyph' }))).toBe('first ▾');
    expect(text(one('<p><textarea>line</textarea></p>', { controls: 'glyph' }))).toBe('line');
  });
  test('button / label content kept; one warning per control kind', () => {
    const r = convert('<form><label>Name <input value="x"> <input value="y"></label> <button>Send</button></form>', { controls: 'glyph' });
    expect(text(r.frame.paragraphs[0])).toBe('Name x y Send');
    expect(r.warnings.filter((w) => w.code === 'form-control-static')).toHaveLength(1);
  });
  test('fieldset: legend bold, indented with a left rule', () => {
    const ps = paras('<fieldset><legend>L</legend><p>body</p></fieldset>', { controls: 'glyph' });
    expect(ps[0].children[0].fontWeight).toBe('bold');
    expect(ps[1].style.leftRule).toBeDefined();
    expect(ps[1].style.leftIndent).toBe(12);
  });
  test('input type=image goes through the image path', () => {
    const r = convert('<p><input type="image" src="https://example.com/b.png" width="10" height="10" alt="btn"></p>', { images: 'link' });
    expect(r.frame.paragraphs[0].children[0].type).toBe('inline-box');
  });
});

describe("meter / progress → generated bar boxes (controls: 'glyph')", () => {
  const convert = (h: string) => convertRaw(h, { controls: 'glyph' });
  test('meter: 5em × 1em box, fill proportional to value', () => {
    const r = convert('<p style="font-size:20px"><meter value="0.5"></meter></p>');
    const box = r.frame.paragraphs[0].children[0];
    expect(box.type).toBe('inline-box');
    expect(box.inlineWidget).toMatchObject({ width: 100, height: 20 });
    const svg = r.inlineBoxes[box.inlineWidget!.id!];
    expect(svg).toContain('width="49"'); // (100 - 2) × 0.5
    expect(svg).toContain('#2e7d32');
  });
  test('meter colour follows low / high / optimum', () => {
    const svg = (h: string) => { const r = convert(h); return r.inlineBoxes[r.frame.paragraphs[0].children[0].inlineWidget!.id!]; };
    expect(svg('<meter min="0" max="100" low="30" high="70" optimum="80" value="10"></meter>')).toContain('#c62828');
    expect(svg('<meter min="0" max="100" low="30" high="70" optimum="80" value="50"></meter>')).toContain('#f9a825');
  });
  test('progress: indeterminate has only the track', () => {
    const r = convert('<p><progress></progress><progress value="3" max="4"></progress></p>');
    const [a, b] = r.frame.paragraphs[0].children;
    expect(a.inlineWidget!.width).toBe(160);
    expect(r.inlineBoxes[a.inlineWidget!.id!].match(/<rect/g)).toHaveLength(1);
    expect(r.inlineBoxes[b.inlineWidget!.id!].match(/<rect/g)).toHaveLength(2);
  });
});

describe('media and embedded content', () => {
  test('video poster → image box', () => {
    const r = convert('<p><video poster="https://example.com/p.png" width="64" height="36"></video></p>', { images: 'link' });
    const box = r.frame.paragraphs[0].children[0];
    expect(box.inlineWidget).toMatchObject({ width: 64, height: 36 });
    expect(r.inlineBoxes[box.inlineWidget!.id!]).toContain('p.png');
  });
  test('video fallback content wins over a placeholder', () => {
    const r = convert('<video src="v.mp4"><source src="v.webm"><track src="t.vtt">Your browser <a href="v.mp4">download</a></video>');
    expect(text(r.frame.paragraphs[0])).toBe('Your browser download');
    expect(r.dropped).toEqual([]);
  });
  test('audio without fallback → link placeholder from <source>', () => {
    const r = convert('<audio controls><source src="https://example.com/song.mp3"></audio>');
    const p = r.frame.paragraphs[0];
    expect(text(p)).toBe('[audio: song.mp3]');
    expect(p.children[0].data?.href).toBe('https://example.com/song.mp3');
    expect(r.warnings.some((w) => w.code === 'embed-as-placeholder')).toBe(true);
  });
  test('iframe / embed → link placeholder; title preferred; unsafe url not linked', () => {
    const r = convert('<p><iframe src="https://example.com/x" title="Map"></iframe> <embed src="javascript:alert(1)"></p>');
    const p = r.frame.paragraphs[0];
    expect(text(p)).toBe('[iframe: Map] [embed: javascript:alert(1)]');
    expect(p.children[0].data?.href).toBe('https://example.com/x');
    expect(p.children.at(-1)!.data).toBeUndefined();
  });
  test('object: image type → image, else fallback content', () => {
    const img = convert('<object data="https://example.com/a.png" type="image/png" width="5" height="5"></object>', { images: 'link' });
    expect(img.frame.paragraphs[0].children[0].type).toBe('inline-box');
    const fb = convert('<object data="x.swf"><param name="a" value="b">Fallback text</object>');
    expect(text(fb.frame.paragraphs[0])).toBe('Fallback text');
  });
  test('canvas: fallback content or dropped', () => {
    expect(text(one('<canvas>chart: up 5%</canvas>'))).toBe('chart: up 5%');
    expect(convert('<canvas></canvas>').dropped.map((d) => d.tag)).toEqual(['canvas']);
  });
  test('picture → its <img>, sources ignored silently', () => {
    const r = convert('<picture><source srcset="a.avif"><img src="https://example.com/a.png" width="4" height="4"></picture>', { images: 'link' });
    expect(r.frame.paragraphs[0].children[0].type).toBe('inline-box');
    expect(r.dropped).toEqual([]);
  });
  test('math → plain text without annotations', () => {
    const r = convert('<p><math><mi>x</mi><mo>=</mo><mn>2</mn><annotation>x=2 tex</annotation></math></p>');
    expect(text(r.frame.paragraphs[0])).toBe('x=2');
    expect(r.warnings.some((w) => w.code === 'mathml-as-text')).toBe(true);
  });
});

describe("hardBreak: 'paragraph'", () => {
  test('br ends the paragraph; inner edges lose paragraph spacing', () => {
    const r = convert('<p>a<br>b<br>c</p>', { hardBreak: 'paragraph' });
    const ps = r.frame.paragraphs;
    expect(ps.map(text)).toEqual(['a', 'b', 'c']);
    expect(ps.map((p) => p.style.spaceAfter)).toEqual([0, 0, 12]);
    expect(r.warnings).toEqual([]);
  });
  test('default newline keeps one paragraph', () => {
    expect(paras('<p>a<br>b</p>').map(text)).toEqual(['a\nb']);
  });
  test('in a list item, continuation lines get no marker', () => {
    const ps = paras('<ul><li>a<br>b</li></ul>', { hardBreak: 'paragraph' });
    expect(ps.map((p) => p.style.listStyle?.type)).toEqual(['bullet', 'none']);
  });
});

describe('table nesting depth', () => {
  const nested = '<table><tr><td>outer<table><tr><td>in1</td><td>in2</td></tr></table></td></tr></table>';
  test('within the cap, nested tables convert as boxes', () => {
    const r = convert(nested, T);
    expect(r.warnings).toEqual([]);
  });
  test('past maxTableDepth the inner table is flattened to text rows', () => {
    const r = convert(nested, { ...T, maxTableDepth: 1 });
    expect(r.warnings.some((w) => w.code === 'table-depth-exceeded')).toBe(true);
    expect(Object.keys(r.inlineBoxes)).toHaveLength(1);
  });
  test("a nested table's box is painted inside the outer table, not a placeholder", () => {
    const r = convert(nested, T);
    const ids = Object.keys(r.inlineBoxes);
    expect(ids).toHaveLength(2);
    const outer = r.inlineBoxes[r.frame.paragraphs[0].children[0].inlineWidget!.id!];
    const inner = ids.find((id) => r.inlineBoxes[id] !== outer)!;
    expect(outer).toContain(r.inlineBoxes[inner]);
    expect(outer).not.toContain('stroke-dasharray="2,2"');
  });
  test('maxTableDepth: 0 flattens the top-level table', () => {
    const r = convert('<table><tr><td>a</td><th>b</th></tr></table>', { maxTableDepth: 0 });
    expect(r.frame.paragraphs.map(text)).toEqual(['a | b']);
  });
  test('a deep pathological nest does not blow up', () => {
    const deep = '<table><tr><td>'.repeat(200) + 'x' + '</td></tr></table>'.repeat(200);
    const r = convert(deep, T);
    expect(r.warnings.filter((w) => w.code === 'table-depth-exceeded')).toHaveLength(1);
    expect(r.warnings.some((w) => w.code === 'table-render-failed')).toBe(false);
  });
});

describe("controls: 'svg' (default) — Chrome-shaped icons as inline boxes", () => {
  const boxes = (html: string, opts = {}) => {
    const r = convert(html, opts);
    return r.frame.paragraphs.flatMap((p) => p.children).filter((c) => c.type === 'inline-box').map((c) => ({ w: c.inlineWidget!, svg: r.inlineBoxes[c.inlineWidget!.id!] }));
  };
  test('checkbox: 13 px box + UA margins at 16 px, accent fill and white tick when checked', () => {
    const [off, on] = boxes('<p><input type="checkbox"> a <input type="checkbox" checked> b</p>');
    expect(off.w).toMatchObject({ width: 20, height: 17 });
    expect(off.svg).toContain('stroke="#767676"');
    expect(on.svg).toContain('fill="#0075ff"');
    expect(on.svg).toContain('stroke="#ffffff"');
  });
  test('sizes scale with the font size', () => {
    const [b] = boxes('<p style="font-size:32px"><input type="checkbox"></p>');
    expect(b.w).toMatchObject({ width: 40, height: 34 });
  });
  test('radio: ring, plus an accent dot when selected', () => {
    const [off, on] = boxes('<p><input type="radio"><input type="radio" checked></p>');
    expect(off.w.width).toBe(21);
    expect(off.svg.match(/<circle/g)).toHaveLength(1);
    expect(on.svg.match(/<circle/g)).toHaveLength(2);
    expect(on.svg).toContain('#0075ff');
  });
  test('disabled controls are greyed', () => {
    const [b] = boxes('<p><input type="checkbox" checked disabled></p>');
    expect(b.svg).not.toContain('#0075ff');
  });
  test('select: a bordered box with the chosen option and the chevron inside', () => {
    const r = convert('<p><select><option>Monthly</option><option selected>Yearly</option></select></p>');
    const p = r.frame.paragraphs[0];
    expect(p.children).toHaveLength(1);
    const svg = r.inlineBoxes[p.children[0].inlineWidget!.id!];
    expect(svg).toContain('>Yearly</text>');
    expect(svg).toContain('<polyline');
    expect(svg).toContain('stroke="#767676"');
    expect(p.children[0].inlineWidget).toMatchObject({ height: 19, baselineOffset: 5 });
  });
  test('details: a drawn triangle (right when closed, down when open) leads the summary', () => {
    const closed = convert('<details><summary>S</summary>x</details>');
    const open = convert('<details open><summary>S</summary>x</details>');
    const tri = (r: typeof closed) => r.inlineBoxes[r.frame.paragraphs[0].children[0].inlineWidget!.id!];
    expect(text(closed.frame.paragraphs[0])).toBe('￼S');
    expect(tri(closed)).toContain('<polygon');
    expect(tri(closed)).not.toEqual(tri(open));
  });
  test('task list: checkbox box hangs into the marker zone, no bullet', () => {
    const r = convertMd('- [x] done\n- [ ] todo\n- plain\n');
    const [a, b, c] = r.frame.paragraphs;
    expect(a.style.listStyle?.type).toBe('none');
    expect(a.children[0].type).toBe('inline-box');
    expect(a.style.textIndent).toBe(-20);
    expect(text(a)).toBe('￼done');
    expect(r.inlineBoxes[a.children[0].inlineWidget!.id!]).toContain('#0075ff');
    expect(r.inlineBoxes[b.children[0].inlineWidget!.id!]).not.toContain('#0075ff');
    expect(c.style.listStyle?.type).toBe('bullet');
    expect(c.style.textIndent).toBeUndefined();
  });
  test("controls: 'glyph' keeps the characters", () => {
    expect(text(one('<p><input type="checkbox" checked><select><option>a</option></select></p>', { controls: 'glyph' }))).toBe('☑a ▾');
  });
});

describe("controls: 'svg' — the remaining widgets", () => {
  const first = (html: string, opts = {}) => {
    const r = convert(html, opts);
    const c = r.frame.paragraphs[0].children.find((x) => x.type === 'inline-box')!;
    return { w: c.inlineWidget!, svg: r.inlineBoxes[c.inlineWidget!.id!], r };
  };
  test('progress: 10em × 1em, 0.5em pill track, accent fill, 0.2em below the baseline', () => {
    const { w, svg } = first('<p><progress value="70" max="100"></progress></p>');
    expect(w).toMatchObject({ width: 160, height: 16, baselineOffset: 3.2 });
    expect(svg).toContain('fill="#efefef" stroke="#b2b2b2"');
    expect(svg).toContain('fill="#0075ff"');
    expect(svg).toContain('H112'); // fill ends at 70 % of 160
  });
  test('indeterminate progress: a frozen accent segment, not an empty track', () => {
    const { svg } = first('<p><progress></progress></p>');
    expect(svg).toContain('fill="#0075ff"');
    expect(svg).toContain('x="102.4"'); // 64 % of the track
  });
  test('meter: 5em, #cacaca border, Chrome colours per region', () => {
    const svg = (h: string) => first(h).svg;
    const ok = first('<p><meter value="0.35"></meter></p>');
    expect(ok.w).toMatchObject({ width: 80, height: 16 });
    expect(ok.svg).toContain('stroke="#cacaca"');
    expect(ok.svg).toContain('#107c10');
    expect(svg('<p><meter min="0" max="100" low="30" high="70" optimum="80" value="55"></meter></p>')).toContain('#ffb900');
    expect(svg('<p><meter min="0" max="100" low="30" high="70" optimum="80" value="12"></meter></p>')).toContain('#d83b01');
  });
  test('text input: 7px × size + 13px wide, 21px tall, value inside, placeholder grey, password masked', () => {
    const t = first('<p><input value="Ada"></p>');
    expect(t.w).toMatchObject({ width: 153, height: 21, baselineOffset: 6 });
    expect(t.svg).toContain('>Ada</text>');
    expect(first('<p><input size="5"></p>').w.width).toBe(48);
    expect(first('<p><input placeholder="name"></p>').svg).toContain('fill="#757575"');
    expect(first('<p><input type="password" value="abc"></p>').svg).toContain('>•••</text>');
    expect(first('<p><input type="email" value="&lt;x&gt;"></p>').svg).toContain('>&lt;x&gt;</text>');
  });
  test('date / time: format hint and a picker icon', () => {
    expect(first('<p><input type="date"></p>').svg).toContain('mm/dd/yyyy');
    expect(first('<p><input type="time"></p>').svg).toContain('<circle');
  });
  test('textarea: size from rows / cols, text inside, resize grip', () => {
    const a = first('<p><textarea>Notes</textarea></p>');
    expect(a.w.height).toBe(36);
    expect(a.svg).toContain('>Notes</text>');
    expect(a.svg).toContain('stroke="#666666"');
    const b = first('<p><textarea rows="4" cols="30"></textarea></p>');
    expect(b.w.height).toBe(66);
    expect(b.w.width).toBeGreaterThan(a.w.width);
  });
  test('buttons: #efefef face, 1px border, label inside', () => {
    for (const html of ['<p><button>Cancel</button></p>', '<p><input type="submit" value="Cancel"></p>']) {
      const b = first(html);
      expect(b.w).toMatchObject({ height: 21, baselineOffset: 6 });
      expect(b.svg).toContain('fill="#efefef" stroke="#767676"');
      expect(b.svg).toContain('>Cancel</text>');
    }
    expect(first('<p><input type="reset"></p>').svg).toContain('>Reset</text>');
  });
  test('range, color, file', () => {
    const rg = first('<p><input type="range" value="25"></p>');
    expect(rg.w).toMatchObject({ width: 133, height: 20 });
    expect(rg.svg).toContain('<circle');
    expect(first('<p><input type="color" value="#ff0000"></p>').svg).toContain('fill="#ff0000"');
    const fl = convert('<p><input type="file"></p>').frame.paragraphs[0];
    expect(text(fl)).toBe('￼ No file chosen');
  });
  test('fieldset: a box with the legend in a gap of the top border', () => {
    const r = convert('<fieldset><legend>Account</legend><p>body</p></fieldset>', { ...T, width: 300 });
    expect(r.frame.paragraphs).toHaveLength(1);
    const box = r.frame.paragraphs[0].children[0];
    expect(box.inlineWidget!.width).toBe(300);
    const svg = r.inlineBoxes[box.inlineWidget!.id!];
    expect(svg).toContain('stroke="#9b9b9b"');
    expect(svg.match(/<svg/g)!.length).toBe(2); // legend + content
  });
  test("controls: 'glyph' keeps the text forms", () => {
    const p = convert('<p><input value="v"><button>go</button><textarea>t</textarea></p>', { controls: 'glyph' }).frame.paragraphs[0];
    expect(text(p)).toBe('vgot');
  });
});
