/**
 * walk.ts — DOM → Paragraph[].
 *
 * One pass over the tree. Inline nodes accumulate `TextRun`s into the current
 * paragraph buffer; a block child flushes the buffer and recurses with a fresh
 * (possibly derived) paragraph/run style.
 */
import type { Paragraph, ParagraphStyle, TextRun, TableFrame, TableRow, TableCell, ListStyle, NumberFormat } from '@vyaz/core';
import { layoutTableFrame, layoutTextFrame } from '@vyaz/core';
import { renderTableToSVG, renderToSVG } from '@vyaz/renderer';
import type { ResolvedOptions } from './options.js';
import { Collector } from './warnings.js';
import { parseInlineStyle } from './inline-style.js';
import { NODE_ELEMENT, NODE_TEXT } from './dom.js';
import { INLINE_STYLE, isInline, BLOCK_TEXT, BLOCK_CONTAINER, PRE_LIKE, TRANSPARENT, LIST, DROPPED } from './tags.js';
import { resolveImg } from './image.js';
import { sanitizeSvg } from './svg.js';
import {
  checkboxIcon, radioIcon, disclosureIcon, progressIcon, meterIcon, rangeIcon,
  textFieldIcon, selectIcon, buttonIcon, textareaIcon, colorIcon, type ControlIcon,
} from './controls.js';
import { quoteMarks, legacyFontSize, legacyColor, bidiControls, meterSvg, progressSvg, meterState, progressState, isCustomElement } from './semantics.js';

type RunStyle = Omit<TextRun, 'type' | 'text' | 'inlineWidget'>;

interface Ctx {
  opts: ResolvedOptions;
  col: Collector;
  out: Paragraph[];
  /** SVG fragments for inline-box widgets (tables so far), keyed by id — shared across the whole document, mutated in place. */
  inlineBoxes: Record<string, string>;
  /** Monotonic id source for inline-box widgets. An object (not a number) so it stays shared when `ctx` is spread for a sub-walk (e.g. a table cell's own content). */
  idSeq: { n: number };
  /** `<q>` nesting depth — alternates primary / secondary quote marks. Shared across sub-walks. */
  qDepth: { n: number };
  /** Open `<nobr>` elements — spaces inside become no-break spaces. */
  nobr: { n: number };
  /** Elements consumed by a parent's handler (a task-list checkbox), skipped by the walk. */
  skip: WeakSet<Node>;
  /** Nesting depth of the `<table>` being converted (0 = not inside a table). Per sub-walk, not shared. */
  tableDepth: number;
}

/** `<br>` runs that end a paragraph under `hardBreak: 'paragraph'`. */
const BREAKS = new WeakSet<TextRun>();

const WS_RE = /\s+/g;

function baseParaStyle(): ParagraphStyle {
  return { alignment: 'left', lineHeight: 1.4, spaceBefore: 0, spaceAfter: 0, whiteSpace: 'normal' };
}

function baseRunStyle(o: ResolvedOptions): RunStyle {
  return {
    fontFamily: o.baseFamily,
    fontSize: o.baseSize,
    fontWeight: 'normal',
    fontStyle: 'normal',
    color: '#000000',
  };
}

/** Merge an inline-tag style delta + its `style=""` + `resolveStyle` onto `cur`. */
function inlineStyleFor(el: Element, tag: string, cur: RunStyle, o: ResolvedOptions): RunStyle {
  let next: RunStyle = { ...cur };
  const delta = INLINE_STYLE[tag];
  if (delta) next = { ...next, ...delta(next, o.monospaceFamily) } as RunStyle;
  if (tag === 'a') {
    next.color = o.linkColor;
    next.underline = true;
  }
  if (tag === 'font') {
    const color = legacyColor(el.getAttribute?.('color'));
    if (color) next.color = color;
    const face = el.getAttribute?.('face')?.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '');
    if (face) next.fontFamily = face;
    const size = legacyFontSize(el.getAttribute?.('size'), o.baseSize);
    if (size) next.fontSize = size;
  }
  const styleAttr = el.getAttribute?.('style');
  if (styleAttr) {
    const parsed = parseInlineStyle(styleAttr, next.fontSize);
    next = { ...next, ...parsed.run } as RunStyle;
  }
  if (o.resolveStyle) {
    const extra = o.resolveStyle(el);
    if (extra) next = { ...next, ...extra } as RunStyle;
  }
  return withDecorationBox(cur, next);
}

/**
 * Record the decorating box: when this element turns a decoration on, its own
 * font size is what Chrome draws that line with (see
 * `TextRun.decorationFontSize`). An outer box already decorating wins;
 * `text-decoration: none` drops it.
 */
function withDecorationBox(cur: RunStyle, next: RunStyle): RunStyle {
  const prev = cur.decorationFontSize ?? {};
  const box: { underline?: number; strikethrough?: number } = {};
  if (next.underline) box.underline = cur.underline && prev.underline !== undefined ? prev.underline : next.fontSize;
  if (next.strikethrough) box.strikethrough = cur.strikethrough && prev.strikethrough !== undefined ? prev.strikethrough : next.fontSize;
  const out = { ...next };
  if (box.underline === undefined && box.strikethrough === undefined) delete out.decorationFontSize;
  else out.decorationFontSize = box;
  return out;
}

function mkRun(text: string, s: RunStyle): TextRun {
  return { type: 'text', text, ...s };
}

/** `<a href>` schemes allowed through to `TextRun.data.href`. Everything else (`javascript:`, `data:`, `vbscript:`, …) is a known XSS vector for a link embedded in SVG output. */
const ALLOWED_HREF_SCHEMES = new Set(['http:', 'https:', 'mailto:', 'tel:']);

function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('/') || trimmed.startsWith('.')) return true; // fragment / relative
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed);
  if (!scheme) return true; // no scheme at all — relative
  return ALLOWED_HREF_SCHEMES.has(scheme[1].toLowerCase() + ':');
}

/** Collapse runs of whitespace to a single space (skipped inside <pre>). */
function collapse(text: string): string {
  return text.replace(WS_RE, ' ');
}

/** Append a text/inline node's runs into `buffer`. */
function appendInline(
  node: Node,
  style: RunStyle,
  buffer: TextRun[],
  pre: boolean,
  ctx: Ctx,
): void {
  if (node.nodeType === NODE_TEXT) {
    const raw = node.nodeValue ?? '';
    let text = pre ? raw : collapse(raw);
    if (ctx.nobr.n > 0) text = text.replace(/ /g, '\u00A0');
    if (text) buffer.push(mkRun(text, style));
    return;
  }
  if (node.nodeType !== NODE_ELEMENT) return;

  const el = node as Element;
  if (ctx.skip.has(el)) return;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    const r = mkRun('\n', style);
    if (ctx.opts.hardBreak === 'paragraph') BREAKS.add(r);
    buffer.push(r);
    return;
  }
  if (tag === 'wbr') {
    // A line-break opportunity, no visible glyph.
    buffer.push(mkRun('\u200B', style));
    return;
  }

  if (tag === 'img') {
    handleImg(el, style, buffer, ctx);
    return;
  }

  if (tag in DROPPED) {
    ctx.col.drop(el, DROPPED[tag]);
    return;
  }

  const custom = isCustomElement(tag);
  if (custom) {
    ctx.col.warnOnce('custom-element-as-span', tag, `<${tag}> (custom element) converted as a plain inline span`);
  } else if (!isInline(tag)) {
    // A block element nested directly in inline flow — flatten its text, warn.
    ctx.col.warn('block-in-inline', tag, `<${tag}> inside inline flow was flattened`);
    for (const child of Array.from(el.childNodes)) appendInline(child, style, buffer, pre, ctx);
    return;
  }

  if (handleReplaced(el, tag, style, buffer, pre, ctx)) return;

  const next = inlineStyleFor(el, tag, style, ctx.opts);

  if (tag === 'a') {
    const href = el.getAttribute?.('href');
    if (href) {
      if (isSafeHref(href)) {
        next.data = { ...next.data, href };
      } else {
        ctx.col.warn('link-href-unsafe', 'a', `href="${href}" has a disallowed scheme, dropped`);
      }
    }
  }
  // Semantic attributes the paint has no use for, kept as run metadata.
  if ((tag === 'abbr' || tag === 'acronym' || tag === 'dfn') && el.getAttribute?.('title')) {
    next.data = { ...next.data, title: el.getAttribute('title')! };
  }
  if (tag === 'time' && el.getAttribute?.('datetime')) {
    next.data = { ...next.data, datetime: el.getAttribute('datetime')! };
  }
  if (tag === 'data' && el.getAttribute?.('value') != null) {
    next.data = { ...next.data, value: el.getAttribute('value')! };
  }

  let open = '';
  let close = '';
  if (tag === 'q') {
    [open, close] = quoteMarks(el, ctx.qDepth.n, ctx.opts.lang);
  } else if (tag === 'rt') {
    ctx.col.warnOnce('ruby-inline', 'ruby', 'ruby annotation set inline after its base, in smaller type');
    // Without <rp> the annotation would run into the base text — add the parentheses <rp> would give.
    if (el.previousElementSibling?.tagName.toLowerCase() !== 'rp') { open = '('; close = ')'; }
  }
  const bidi = bidiControls(tag, el.getAttribute?.('dir'));
  if (bidi) { open = bidi[0] + open; close = close + bidi[1]; }

  if (open) buffer.push(mkRun(open, next));
  if (tag === 'q') ctx.qDepth.n++;
  if (tag === 'nobr') ctx.nobr.n++;
  for (const child of Array.from(el.childNodes)) appendInline(child, next, buffer, pre, ctx);
  if (tag === 'nobr') ctx.nobr.n--;
  if (tag === 'q') ctx.qDepth.n--;
  if (close) buffer.push(mkRun(close, next));
}

/** The icon's box already holds its trailing margin: drop the whitespace that follows a leading icon. */
function trimAfterIcon(buffer: TextRun[]): void {
  for (let i = 1; i < buffer.length; i++) {
    buffer[i].text = buffer[i].text.replace(/^[ \t\n]+/, '');
    if (buffer[i].text !== '') return;
  }
}

/** Push a drawn control icon (controls.ts) as an inline box. */
function pushIcon(prefix: string, icon: ControlIcon, style: RunStyle, buffer: TextRun[], ctx: Ctx): void {
  pushBox(prefix, icon.width, icon.height, icon.svg, style, buffer, ctx, icon.baseline);
}

/** First family of a run (a control paints its own `<text>`). */
function familyOf(style: RunStyle): string {
  return Array.isArray(style.fontFamily) ? style.fontFamily[0] ?? 'Arial' : style.fontFamily;
}

function positiveInt(raw: string, dflt: number): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : dflt;
}

/**
 * Width of `text` in px, through the engine when the family is registered;
 * else an estimate (0.55 em per character) — a control must still get a size
 * when the caller converts before registering fonts.
 */
function measureText(text: string, family: string, size: number, ctx: Ctx): number {
  if (!text) return 0;
  try {
    const r = layoutTextFrame({
      wrap: false,
      paragraphs: [{
        style: { alignment: 'left', lineHeight: 1, spaceBefore: 0, spaceAfter: 0 },
        children: [{ type: 'text', text, fontFamily: family, fontSize: size, fontWeight: 'normal', fontStyle: 'normal', color: '#000000' }],
      }],
    }, { mode: ctx.opts.mode, onMissingFont: 'substitute' });
    if (r.content.width > 0) return r.content.width;
  } catch {
    // no font registered at all — fall through to the estimate
  }
  return text.length * size * 0.55;
}

/** Chrome's labels for the input types that are buttons. */
const BUTTON_LABELS: Record<string, string> = { submit: 'Submit', reset: 'Reset', button: '' };

/** Format hints Chrome shows in an empty date / time field (en-US). */
const DATE_HINTS: Record<string, { hint: string; icon: 'calendar' | 'clock'; size: number }> = {
  date: { hint: 'mm/dd/yyyy', icon: 'calendar', size: 15 },
  'datetime-local': { hint: 'mm/dd/yyyy, --:-- --', icon: 'calendar', size: 25 },
  month: { hint: '--------- ----', icon: 'calendar', size: 18 },
  week: { hint: 'Week --, ----', icon: 'calendar', size: 17 },
  time: { hint: '--:-- --', icon: 'clock', size: 12 },
};

/** `controls: 'svg'` — every `<input>` type other than checkbox / radio / hidden / image. */
function drawInput(el: Element, type: string, style: RunStyle, buffer: TextRun[], ctx: Ctx): void {
  const attr = (n: string) => el.getAttribute?.(n) ?? '';
  const disabled = el.hasAttribute?.('disabled');
  const fam = familyOf(style);
  const measure = (t: string, f: string, z: number) => measureText(t, f, z, ctx);
  if (type in BUTTON_LABELS) {
    const label = el.hasAttribute?.('value') ? attr('value') : BUTTON_LABELS[type];
    pushIcon('button', buttonIcon(style.fontSize, label, fam, measure, disabled), style, buffer, ctx);
    return;
  }
  if (type === 'range') {
    const minRaw = Number.parseFloat(attr('min'));
    const min = Number.isFinite(minRaw) ? minRaw : 0;
    const maxRaw = Number.parseFloat(attr('max'));
    const max = Number.isFinite(maxRaw) ? maxRaw : 100;
    const vRaw = Number.parseFloat(attr('value'));
    const v = Number.isFinite(vRaw) ? vRaw : (min + max) / 2;
    pushIcon('range', rangeIcon(style.fontSize, max > min ? (v - min) / (max - min) : 0, disabled), style, buffer, ctx);
    return;
  }
  if (type === 'color') {
    pushIcon('color', colorIcon(style.fontSize, attr('value') || '#000000'), style, buffer, ctx);
    return;
  }
  if (type === 'file') {
    // Chrome: a "Choose File" button, then the file-name label.
    pushIcon('button', buttonIcon(style.fontSize, 'Choose File', fam, measure, disabled), style, buffer, ctx);
    buffer.push(mkRun(' No file chosen', { ...style, fontSize: (40 / 3) * (style.fontSize / 16) }));
    return;
  }
  const value = attr('value');
  const h = DATE_HINTS[type];
  const size = positiveInt(attr('size'), h?.size ?? 20);
  if (h) {
    pushIcon('input', textFieldIcon(style.fontSize, { text: value || h.hint, size, family: fam, disabled, icon: h.icon }), style, buffer, ctx);
    return;
  }
  const shown = type === 'password' ? '•'.repeat(value.length) : value;
  const ph = !shown && !!attr('placeholder');
  pushIcon('input', textFieldIcon(style.fontSize, { text: shown || attr('placeholder'), placeholder: ph, size, family: fam, disabled }), style, buffer, ctx);
}


/** Push an inline-box run whose SVG fragment is stored under a fresh id. */
function pushBox(prefix: string, width: number, height: number, svg: string, style: RunStyle, buffer: TextRun[], ctx: Ctx, baselineOffset?: number): void {
  const id = `${prefix}-${ctx.idSeq.n++}`;
  ctx.inlineBoxes[id] = svg;
  buffer.push({
    type: 'inline-box',
    text: '￼',
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: 'normal',
    fontStyle: 'normal',
    color: style.color,
    inlineWidget: { width, height, id, ...(baselineOffset ? { baselineOffset } : {}) },
  });
}

/**
 * `<img>` → an inline-box run (the box's SVG fragment goes in `ctx.inlineBoxes`),
 * or an `alt`-text run when the image can't be resolved. `<img>` is inline, so a
 * bare one in block flow still lands here (via `isInline`) and gets flushed into
 * its own paragraph.
 */
function handleImg(el: Element, style: RunStyle, buffer: TextRun[], ctx: Ctx, srcAttr = 'src'): boolean {
  const r = resolveImg(el, ctx.opts, ctx.col, srcAttr);
  if (r.kind === 'box') {
    pushBox('img', r.width, r.height, r.svg, style, buffer, ctx);
    return true;
  }
  if (r.kind === 'text' && r.text) {
    buffer.push(mkRun(r.text, style));
    return true;
  }
  return false;
}

/** Children that are not fallback content of a media / embed element. */
const NOT_FALLBACK = new Set(['source', 'track', 'param']);

/**
 * Append an element's fallback content (what HTML shows when the replaced
 * content can't be), skipping `<source>`/`<track>`/`<param>`. True when it
 * produced anything.
 */
function appendFallback(el: Element, style: RunStyle, buffer: TextRun[], pre: boolean, ctx: Ctx): boolean {
  const tmp: TextRun[] = [];
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === NODE_ELEMENT && NOT_FALLBACK.has((child as Element).tagName.toLowerCase())) continue;
    appendInline(child, style, tmp, pre, ctx);
  }
  if (!tmp.some((r) => r.type === 'inline-box' || r.text.trim() !== '')) return false;
  buffer.push(...tmp);
  return true;
}

/** Last path segment of a URL, for a placeholder label. */
function urlLabel(url: string): string {
  const clean = url.split(/[?#]/)[0].replace(/\/+$/, '');
  return clean.slice(clean.lastIndexOf('/') + 1) || clean;
}

/** `[label]` placeholder for content that can't be drawn; a link to `url` when it is safe. */
function pushPlaceholder(el: Element, tag: string, url: string, style: RunStyle, buffer: TextRun[], ctx: Ctx): void {
  const label = el.getAttribute?.('title') || el.getAttribute?.('aria-label') || (url ? urlLabel(url) : '');
  const text = label ? `[${tag}: ${label}]` : `[${tag}]`;
  if (url && isSafeHref(url)) {
    buffer.push(mkRun(text, withDecorationBox(style, { ...style, color: ctx.opts.linkColor, underline: true, data: { ...style.data, href: url } })));
  } else {
    buffer.push(mkRun(text, style));
  }
  ctx.col.warn('embed-as-placeholder', tag, `<${tag}> can't be drawn — replaced by the text "${text}"`);
}

/** Text of an element, whitespace-collapsed, skipping MathML annotations. */
function plainText(node: Node): string {
  if (node.nodeType === NODE_TEXT) return node.nodeValue ?? '';
  if (node.nodeType !== NODE_ELEMENT) return '';
  const tag = (node as Element).tagName.toLowerCase();
  if (tag === 'annotation' || tag === 'annotation-xml') return '';
  return Array.from(node.childNodes).map(plainText).join('');
}

/**
 * Form controls, media, embeds, `<meter>`/`<progress>`, MathML: elements whose
 * rendering is not their child text. Returns `true` when handled.
 */
function handleReplaced(el: Element, tag: string, style: RunStyle, buffer: TextRun[], pre: boolean, ctx: Ctx): boolean {
  const attr = (n: string) => el.getAttribute?.(n) ?? '';
  switch (tag) {
    case 'input': {
      const type = (attr('type') || 'text').toLowerCase();
      if (type === 'hidden') return true;
      if (type === 'image') {
        handleImg(el, style, buffer, ctx);
        return true;
      }
      ctx.col.warnOnce('form-control-static', 'input', 'form controls rendered as static text (their current value / state)');
      const checked = el.hasAttribute?.('checked');
      const disabled = el.hasAttribute?.('disabled');
      if (type === 'checkbox') {
        if (ctx.opts.controls === 'svg') pushIcon('checkbox', checkboxIcon(style.fontSize, checked, disabled), style, buffer, ctx);
        else buffer.push(mkRun(checked ? '☑' : '☐', style));
      } else if (type === 'radio') {
        if (ctx.opts.controls === 'svg') pushIcon('radio', radioIcon(style.fontSize, checked, disabled), style, buffer, ctx);
        else buffer.push(mkRun(checked ? '◉' : '○', style));
      } else if (ctx.opts.controls === 'svg') {
        drawInput(el, type, style, buffer, ctx);
      } else if (type === 'submit' || type === 'reset' || type === 'button') {
        const label = el.hasAttribute?.('value') ? attr('value') : type === 'submit' ? 'Submit' : type === 'reset' ? 'Reset' : '';
        if (label) buffer.push(mkRun(`[${label}]`, style));
      } else if (attr('value')) {
        buffer.push(mkRun(type === 'password' ? '•'.repeat(attr('value').length) : attr('value'), style));
      } else if (attr('placeholder')) {
        buffer.push(mkRun(attr('placeholder'), { ...style, color: '#757575' }));
      }
      return true;
    }
    case 'select': {
      ctx.col.warnOnce('form-control-static', 'select', 'form controls rendered as static text (their current value / state)');
      const options = Array.from(el.querySelectorAll?.('option') ?? []);
      const chosen = options.find((o) => o.hasAttribute('selected')) ?? options[0];
      const text = collapse(chosen?.textContent ?? '').trim();
      if (ctx.opts.controls === 'svg') {
        const fam = familyOf(style);
        const fs = (40 / 3) * (style.fontSize / 16);
        const widest = Math.max(0, ...options.map((o) => measureText(collapse(o.textContent ?? '').trim(), fam, fs, ctx)));
        pushIcon('select', selectIcon(style.fontSize, text, widest, fam, (t, f, z) => measureText(t, f, z, ctx), el.hasAttribute?.('disabled')), style, buffer, ctx);
      } else if (text) {
        buffer.push(mkRun(`${text} ▾`, style));
      }
      return true;
    }
    case 'textarea': {
      ctx.col.warnOnce('form-control-static', 'textarea', 'form controls rendered as static text (their current value / state)');
      const value = el.textContent ?? '';
      if (ctx.opts.controls === 'svg') {
        const rows = positiveInt(attr('rows'), 2);
        const cols = positiveInt(attr('cols'), 20);
        const ph = !value && !!attr('placeholder');
        pushIcon('textarea', textareaIcon(style.fontSize, value || attr('placeholder'), ph, rows, cols, ctx.opts.monospaceFamily), style, buffer, ctx);
      } else if (value) buffer.push(mkRun(value, style));
      else if (attr('placeholder')) buffer.push(mkRun(attr('placeholder'), { ...style, color: '#757575' }));
      return true;
    }
    case 'button': {
      if (ctx.opts.controls !== 'svg') return false; // 'glyph': the button's content as plain inline text
      ctx.col.warnOnce('form-control-static', 'button', 'form controls rendered as static text (their current value / state)');
      const fam = familyOf(style);
      pushIcon('button', buttonIcon(style.fontSize, collapse(el.textContent ?? '').trim(), fam, (t, f, z) => measureText(t, f, z, ctx), el.hasAttribute?.('disabled')), style, buffer, ctx);
      return true;
    }
    case 'meter':
    case 'progress': {
      if (ctx.opts.controls === 'svg') {
        if (tag === 'meter') {
          const m = meterState(el);
          pushIcon('meter', meterIcon(style.fontSize, m.frac, m.region), style, buffer, ctx);
        } else {
          pushIcon('progress', progressIcon(style.fontSize, progressState(el)), style, buffer, ctx);
        }
        return true;
      }
      const b = tag === 'meter' ? meterSvg(el, style.fontSize) : progressSvg(el, style.fontSize);
      pushBox(tag, b.width, b.height, b.svg, style, buffer, ctx);
      return true;
    }
    case 'picture':
      // <source> candidates need media queries / format negotiation — the <img> inside is the fallback every browser has.
      appendFallback(el, style, buffer, pre, ctx);
      return true;
    case 'video':
    case 'audio': {
      if (tag === 'video' && attr('poster') && handleImg(el, style, buffer, ctx, 'poster')) return true;
      if (appendFallback(el, style, buffer, pre, ctx)) {
        ctx.col.warnOnce('media-fallback-content', tag, `<${tag}> replaced by its fallback content`);
        return true;
      }
      const src = attr('src') || el.querySelector?.('source[src]')?.getAttribute('src') || '';
      pushPlaceholder(el, tag, src, style, buffer, ctx);
      return true;
    }
    case 'object':
    case 'applet': {
      if (tag === 'object' && /^image\//i.test(attr('type')) && handleImg(el, style, buffer, ctx, 'data')) return true;
      if (appendFallback(el, style, buffer, pre, ctx)) {
        ctx.col.warnOnce('media-fallback-content', tag, `<${tag}> replaced by its fallback content`);
        return true;
      }
      pushPlaceholder(el, tag, attr('data') || attr('code'), style, buffer, ctx);
      return true;
    }
    case 'iframe':
    case 'frame':
    case 'embed':
      pushPlaceholder(el, tag, attr('src'), style, buffer, ctx);
      return true;
    case 'canvas':
      if (!appendFallback(el, style, buffer, pre, ctx)) ctx.col.drop(el, 'script-drawn, no fallback content');
      return true;
    case 'svg': {
      if (ctx.opts.inlineSvg === 'drop') {
        ctx.col.drop(el, "inline svg (inlineSvg: 'drop')");
        return true;
      }
      const id = `svg-${ctx.idSeq.n++}`;
      const r = sanitizeSvg(el, style.fontSize, id);
      if (r.removed.length) ctx.col.warn('svg-sanitized', 'svg', `removed from inline svg: ${r.removed.join(', ')}`);
      ctx.inlineBoxes[id] = r.svg;
      buffer.push({
        type: 'inline-box', text: '￼',
        fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: 'normal', fontStyle: 'normal', color: style.color,
        inlineWidget: { width: r.width, height: r.height, id },
      });
      return true;
    }
    case 'math': {
      const text = collapse(plainText(el)).trim();
      if (text) {
        ctx.col.warnOnce('mathml-as-text', 'math', 'MathML set as plain inline text (no 2D layout)');
        buffer.push(mkRun(text, style));
      }
      return true;
    }
  }
  return false;
}

/** True when the buffer has any non-whitespace text. */
function hasContent(buffer: TextRun[]): boolean {
  return buffer.some((r) => r.text.trim() !== '' || r.text.includes('\n'));
}

function derive(
  tag: string,
  para: ParagraphStyle,
  run: RunStyle,
  el: Element,
  o: ResolvedOptions,
): { para: ParagraphStyle; run: RunStyle; pre: boolean } {
  let p: ParagraphStyle = { ...para };
  let r: RunStyle = { ...run };
  let pre = false;

  if (/^h[1-6]$/.test(tag)) {
    const mult = o.headingScale[tag as 'h1'];
    r.fontSize = o.baseSize * mult;
    r.fontWeight = 'bold';
    p.spaceBefore = Math.round(r.fontSize * 0.6);
    p.spaceAfter = Math.round(r.fontSize * 0.35);
    p.lineHeight = 1.2;
  } else if (tag === 'p') {
    p.spaceAfter = Math.round(o.baseSize * 0.75);
  } else if (tag === 'blockquote') {
    p.leftIndent = (para.leftIndent ?? 0) + Math.round(o.baseSize * 2.5);
    p.rightIndent = (para.rightIndent ?? 0) + Math.round(o.baseSize);
    p.spaceBefore = p.spaceAfter = Math.round(o.baseSize * 0.5);
    p.leftRule = { width: Math.max(2, Math.round(o.baseSize * 0.2)), color: '#dddddd' };
    r.color = '#555555';
  } else if (PRE_LIKE.has(tag)) {
    pre = true;
    p.whiteSpace = 'pre';
    p.spaceBefore = p.spaceAfter = Math.round(o.baseSize * 0.5);
    r.fontFamily = o.monospaceFamily;
  } else if (tag === 'address') {
    r.fontStyle = 'italic';
    p.spaceAfter = Math.round(o.baseSize * 0.5);
  } else if (tag === 'figcaption') {
    r.fontSize = o.baseSize * 0.85;
    r.color = '#555555';
    p.alignment = 'center';
  } else if (tag === 'dt' || tag === 'legend') {
    r.fontWeight = 'bold';
  } else if (tag === 'dd') {
    p.leftIndent = (para.leftIndent ?? 0) + Math.round(o.baseSize * 2);
    p.spaceAfter = Math.round(o.baseSize * 0.4);
  }

  applyAlignAttr(p, el);
  // Block-level style="" — only text-align / colour-ish bits we can use.
  const styleAttr = el.getAttribute?.('style');
  if (styleAttr) {
    const parsed = parseInlineStyle(styleAttr, r.fontSize);
    if (parsed.align) p.alignment = parsed.align;
    r = withDecorationBox(r, { ...r, ...parsed.run } as RunStyle);
  }
  return { para: p, run: r, pre };
}

/** Obsolete `align="…"` attribute on a block (`<p align=center>`, `<div align=right>`). */
function applyAlignAttr(p: ParagraphStyle, el: Element): void {
  const a = el.getAttribute?.('align')?.trim().toLowerCase();
  if (a === 'left' || a === 'right' || a === 'center' || a === 'justify') p.alignment = a;
  else if (a === 'middle') p.alignment = 'center';
}

/** Paragraph style inside a `BLOCK_CONTAINER` element. */
function containerPara(tag: string, el: Element, para: ParagraphStyle, o: ResolvedOptions): ParagraphStyle {
  const p: ParagraphStyle = { ...para };
  if (tag === 'center') p.alignment = 'center';
  else if (tag === 'figure') {
    // UA style: margin 1em 40px.
    p.leftIndent = (para.leftIndent ?? 0) + Math.round(o.baseSize * 2.5);
    p.rightIndent = (para.rightIndent ?? 0) + Math.round(o.baseSize * 2.5);
  } else if (tag === 'fieldset') {
    // The UA's groove border becomes a left rule; padding as an indent.
    p.leftIndent = (para.leftIndent ?? 0) + Math.round(o.baseSize * 0.75);
    p.leftRule = { width: 2, color: '#c0c0c0' };
  }
  applyAlignAttr(p, el);
  return p;
}

// ── Lists ──────────────────────────────────────────────────────────────

interface ListCtx {
  type: 'bullet' | 'number';
  /** `<ol type>` → numbering format. */
  numberFormat?: NumberFormat;
  /** `<ul type>` → marker glyph. */
  bulletChar?: string;
  /** 0-based nesting depth → `ListStyle.level`. */
  level: number;
  /** `<ol start>` — set on every item so a group break still counts right. */
  start?: number;
}

/** One `<li>` → one (or more, if it holds a sub-list) list Paragraph(s). */
function walkListItem(
  li: Element,
  lc: ListCtx,
  para: ParagraphStyle,
  run: RunStyle,
  ctx: Ctx,
): void {
  const listStyle: ListStyle = {
    type: lc.type,
    level: lc.level,
    ...(lc.type === 'number' && lc.start !== undefined ? { startNumber: lc.start } : {}),
    ...(lc.numberFormat ? { numberFormat: lc.numberFormat } : {}),
    ...(lc.bulletChar ? { bulletChar: lc.bulletChar } : {}),
  };
  // GFM task list: a leading checkbox replaces the bullet, as GitHub draws it.
  // 'svg': the drawn box hangs into the marker zone (negative first-line
  // indent), so the item text stays on the list's text column; 'glyph': ☐ / ☑
  // as the bullet character.
  const box = lc.type === 'bullet' ? leadingCheckbox(li) : undefined;
  let taskIcon: ControlIcon | undefined;
  if (box) {
    ctx.skip.add(box);
    const checked = box.hasAttribute('checked');
    if (ctx.opts.controls === 'svg') {
      taskIcon = checkboxIcon(run.fontSize, checked);
      listStyle.type = 'none';
    } else {
      listStyle.bulletChar = checked ? '☑' : '☐';
    }
  }
  const liPara: ParagraphStyle = {
    ...para, listStyle, spaceAfter: Math.round(ctx.opts.baseSize * 0.2),
    ...(taskIcon ? { textIndent: (para.textIndent ?? 0) - taskIcon.width } : {}),
  };
  // A `hardBreak: 'paragraph'` continuation line keeps the item's indent but gets no marker.
  const contPara: ParagraphStyle = { ...liPara, listStyle: { ...listStyle, type: 'none' } };

  let buffer: TextRun[] = [];
  if (taskIcon) pushIcon('task', taskIcon, run, buffer, ctx);
  let first = true;
  const flush = () => {
    if (first && taskIcon) trimAfterIcon(buffer);
    if (emitParagraphs(buffer, first ? liPara : contPara, contPara, ctx)) first = false;
    buffer = [];
  };

  for (const node of Array.from(li.childNodes)) {
    if (node.nodeType === NODE_ELEMENT) {
      const child = node as Element;
      const tag = child.tagName.toLowerCase();
      if (LIST.has(tag)) {
        flush();
        walkList(child, para, run, ctx, lc.level + 1);
        continue;
      }
    }
    // text / inline / flattened block → into this item's line
    appendInline(node, run, buffer, false, ctx);
  }
  flush();
}

/** The `<input type=checkbox>` a list item starts with (directly or inside its first `<p>`), if any. */
function leadingCheckbox(li: Element): Element | undefined {
  let scope: Element = li;
  for (let depth = 0; depth < 2; depth++) {
    let first: Element | undefined;
    for (const n of Array.from(scope.childNodes)) {
      if (n.nodeType === NODE_TEXT && (n.nodeValue ?? '').trim() === '') continue;
      if (n.nodeType === NODE_ELEMENT) first = n as Element;
      break;
    }
    if (!first) return undefined;
    const tag = first.tagName.toLowerCase();
    if (tag === 'input') return (first.getAttribute('type') ?? '').toLowerCase() === 'checkbox' ? first : undefined;
    if (tag !== 'p') return undefined;
    scope = first;
  }
  return undefined;
}

const OL_TYPES: Record<string, NumberFormat> = { '1': 'decimal', a: 'lower-alpha', A: 'upper-alpha', i: 'lower-roman', I: 'upper-roman' };
const UL_TYPES: Record<string, string> = { disc: '•', circle: '○', square: '▪' };

function walkList(
  el: Element,
  para: ParagraphStyle,
  run: RunStyle,
  ctx: Ctx,
  level: number,
): void {
  const type: ListCtx['type'] = el.tagName.toLowerCase() === 'ol' ? 'number' : 'bullet';
  const startAttr = Number(el.getAttribute?.('start'));
  const lc: ListCtx = { type, level, start: Number.isFinite(startAttr) && startAttr ? startAttr : undefined };
  const typeAttr = el.getAttribute?.('type')?.trim();
  if (typeAttr) {
    if (type === 'number' && OL_TYPES[typeAttr]) lc.numberFormat = OL_TYPES[typeAttr];
    else if (type === 'bullet' && UL_TYPES[typeAttr.toLowerCase()]) lc.bulletChar = UL_TYPES[typeAttr.toLowerCase()];
  }
  if (type === 'number' && el.hasAttribute?.('reversed')) {
    ctx.col.warn('ol-reversed-unsupported', 'ol', '<ol reversed> counts upward — the model has no descending numbering');
  }

  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType !== NODE_ELEMENT) continue;
    const child = node as Element;
    const tag = child.tagName.toLowerCase();
    if (tag === 'li') {
      const value = Number.parseInt(child.getAttribute?.('value') ?? '', 10);
      if (type === 'number' && Number.isFinite(value)) lc.start = value;
      walkListItem(child, lc, para, run, ctx);
      if (lc.start !== undefined) lc.start += 1;
    } else if (LIST.has(tag)) {
      walkList(child, para, run, ctx, level + 1); // <ul> directly inside <ul>
    } else if (tag in DROPPED) {
      ctx.col.drop(child, DROPPED[tag]);
    }
    // stray non-li content in a list is ignored
  }
}

// ── Tables ───────────────────────────────────────────────────────────────
//
// A <table> is laid out and rendered right here (not left for the caller to
// do, like the rest of the model) because @vyaz/converters already depends on both
// @vyaz/core (layoutTableFrame) and @vyaz/renderer (renderTableToSVG) — the
// result is one pre-rendered SVG dropped into the flow as an inline-box, the
// same "self-contained SVG fragment in a box" pattern as an <img>/<progress>
// widget (see options.ts's `resolveImage`, Phase 4).

/** A cell's own content, as an independent TextFrame (recursion — same walk). */
function buildCellFrame(cellEl: Element, ctx: Ctx, runOverride?: Partial<RunStyle>): import('@vyaz/core').TextFrame {
  const run: RunStyle = { ...baseRunStyle(ctx.opts), ...runOverride };
  const out: Paragraph[] = [];
  processChildren(cellEl, baseParaStyle(), run, false, { ...ctx, out, tableDepth: ctx.tableDepth + 1 });
  return { wrap: true, paragraphs: trimParagraphs(out) };
}

/** `colspan`/`rowspan` — only returned when a real span (>1) is given. */
function spanAttr(el: Element, name: string): number | undefined {
  const v = Number(el.getAttribute?.(name));
  return Number.isFinite(v) && v > 1 ? Math.trunc(v) : undefined;
}

function buildTableRow(tr: Element, ctx: Ctx): TableRow | undefined {
  const cells: TableCell[] = [];
  let isHeader = true;
  for (const td of Array.from(tr.children)) {
    const tag = td.tagName.toLowerCase();
    if (tag !== 'td' && tag !== 'th') continue;
    if (tag !== 'th') isHeader = false;
    const content = buildCellFrame(td, ctx, tag === 'th' ? { fontWeight: 'bold' } : undefined);
    const colSpan = spanAttr(td, 'colspan');
    const rowSpan = spanAttr(td, 'rowspan');
    cells.push({
      content,
      ...(colSpan ? { colSpan } : {}),
      ...(rowSpan ? { rowSpan } : {}),
      ...(tag === 'th' ? { style: { bgColor: '#f5f5f5' } } : {}),
    });
  }
  return cells.length > 0 ? { cells, isHeader } : undefined;
}

/** `<table>` → `TableFrame`. `<thead>`/`<tbody>`/`<tfoot>` are transparent — only their `<tr>`s matter. */
function buildTableFrame(tableEl: Element, ctx: Ctx): TableFrame | undefined {
  const rows: TableRow[] = [];
  // <caption> is handled by handleTable() itself; <colgroup>/<col> are
  // presentational-only hints with no equivalent here — silently ignored.
  for (const tr of tableRows(tableEl)) {
    const row = buildTableRow(tr, ctx);
    if (row) rows.push(row);
  }
  if (rows.length === 0) return undefined;
  return {
    rows,
    width: ctx.opts.width,
    defaultCellStyle: { paddings: 6, borderWidths: 1, borderColors: '#ddd' },
  };
}

/** A table's `<tr>`s, through `<thead>`/`<tbody>`/`<tfoot>`. */
function tableRows(tableEl: Element): Element[] {
  const rows: Element[] = [];
  for (const child of Array.from(tableEl.children)) {
    const tag = child.tagName.toLowerCase();
    if (tag === 'tr') rows.push(child);
    else if (tag === 'thead' || tag === 'tbody' || tag === 'tfoot') {
      for (const tr of Array.from(child.children)) if (tr.tagName.toLowerCase() === 'tr') rows.push(tr);
    }
  }
  return rows;
}

/** A table nested past `maxTableDepth` → one text paragraph per row, cells joined by ` | `. */
function flattenTable(tableEl: Element, para: ParagraphStyle, run: RunStyle, ctx: Ctx): void {
  ctx.col.warn('table-depth-exceeded', 'table', `table nested deeper than maxTableDepth (${ctx.opts.maxTableDepth}) — flattened to text rows`);
  for (const tr of tableRows(tableEl)) {
    const cells = Array.from(tr.children)
      .filter((c) => /^t[dh]$/i.test(c.tagName))
      .map((c) => collapse(c.textContent ?? '').trim());
    if (cells.some((c) => c !== '')) ctx.out.push({ style: { ...para }, children: [mkRun(cells.join(' | '), run)] });
  }
}

/**
 * `controls: 'svg'` — `<fieldset>` drawn as Chrome does: a 2 px groove
 * border around the content (padding 0.35em 0.75em 0.625em, margin 0 2px),
 * the `<legend>` sitting in a gap of the top border, its vertical middle on
 * the border. Content and legend are laid out and rendered here (like a
 * `<table>`) and the whole fieldset becomes one inline-box paragraph.
 * When it can't be laid out (no font registered) it falls back to the
 * indented-paragraph form with a `fieldset-render-failed` warning.
 */
function handleFieldset(el: Element, para: ParagraphStyle, run: RunStyle, ctx: Ctx): void {
  const fs = run.fontSize;
  const m = 2 * (fs / 16), bw = 2 * (fs / 16);
  const padX = 0.75 * fs, padT = 0.35 * fs, padB = 0.625 * fs;
  const legendEl = Array.from(el.children).find((c) => c.tagName.toLowerCase() === 'legend');
  const holder = { childNodes: Array.from(el.childNodes).filter((n) => n !== legendEl) } as unknown as Element;
  const out: Paragraph[] = [];
  processChildren(holder, baseParaStyle(), run, false, { ...ctx, out });
  const paragraphs = trimParagraphs(out);
  const legendRuns: TextRun[] = [];
  if (legendEl) for (const n of Array.from(legendEl.childNodes)) appendInline(n, run, legendRuns, false, ctx);
  const legendParas = hasContent(legendRuns) ? trimParagraphs([{ style: baseParaStyle(), children: mergeAdjacent(legendRuns) }]) : [];

  const frameW = ctx.opts.width;
  const innerW = frameW !== undefined ? Math.max(1, frameW - 2 * (m + bw + padX)) : undefined;
  let svgContent = '', svgLegend = '', contentW: number, contentH: number, lw = 0, lh = 0;
  try {
    const layoutOpts = { mode: ctx.opts.mode, onMissingFont: 'substitute' as const };
    const content = layoutTextFrame({ ...(innerW !== undefined ? { width: innerW } : {}), wrap: innerW !== undefined, paragraphs }, layoutOpts);
    contentW = innerW ?? content.content.width;
    contentH = content.content.height;
    if (paragraphs.length) svgContent = renderToSVG(content, { preset: 'browser', sizing: 'frame', width: contentW, height: contentH, inlineBoxes: ctx.inlineBoxes });
    if (legendParas.length) {
      const legend = layoutTextFrame({ wrap: false, paragraphs: legendParas }, layoutOpts);
      lw = legend.content.width;
      lh = legend.content.height;
      svgLegend = renderToSVG(legend, { preset: 'browser', sizing: 'frame', width: lw, height: lh, inlineBoxes: ctx.inlineBoxes });
    }
  } catch (e) {
    // No font to lay out with: the indented-paragraph form, from the paragraphs already converted.
    ctx.col.warn('fieldset-render-failed', 'fieldset', `layout/render failed, drawn as indented paragraphs: ${String((e as Error)?.message ?? e)}`);
    const p2 = containerPara('fieldset', el, para, ctx.opts);
    const add = (q: Paragraph) => ctx.out.push({ ...q, style: { ...q.style, leftIndent: (q.style.leftIndent ?? 0) + (p2.leftIndent ?? 0), leftRule: p2.leftRule } });
    for (const q of legendParas) add({ ...q, children: q.children.map((r) => ({ ...r, fontWeight: 'bold' as const })) });
    for (const q of paragraphs) add(q);
    return;
  }

  const width = contentW + 2 * (m + bw + padX);
  const top = lh ? lh / 2 - bw / 2 : 0; // the border's top edge
  const contentY = lh ? lh + padT : bw + padT;
  const height = contentY + contentH + padB + bw;
  const x0 = m, x1 = width - m, y0 = top, y1 = height;
  // Gap for the legend: its box starts at border + padding, with 2 px padding each side.
  const gx0 = m + bw + padX - 2 * (fs / 16), gx1 = gx0 + lw + 4 * (fs / 16);
  const f = (n: number) => String(Math.round(n * 100) / 100);
  const edge = (inset: number, color: string) => {
    const a = x0 + inset, b = x1 - inset, c = y0 + inset, d = y1 - inset;
    const top = lw ? `M${f(gx0)},${f(c)}H${f(a)}V${f(d)}H${f(b)}V${f(c)}H${f(gx1)}` : `M${f(a)},${f(c)}H${f(b)}V${f(d)}H${f(a)}Z`;
    return `<path d="${top}" fill="none" stroke="${color}" stroke-width="${f(fs / 16)}"/>`;
  };
  let svg = edge(0.5 * (fs / 16), '#9b9b9b') + edge(1.5 * (fs / 16), '#efefef');
  if (svgLegend) svg += `<g transform="translate(${f(gx0 + 2 * (fs / 16))} 0)">${svgLegend}</g>`;
  if (svgContent) svg += `<g transform="translate(${f(m + bw + padX)} ${f(contentY)})">${svgContent}</g>`;

  const id = `fieldset-${ctx.idSeq.n++}`;
  ctx.inlineBoxes[id] = svg;
  ctx.out.push({
    style: { ...para },
    children: [{
      type: 'inline-box', text: '￼',
      fontFamily: run.fontFamily, fontSize: run.fontSize, fontWeight: 'normal', fontStyle: 'normal', color: '#000000',
      inlineWidget: { width, height, id },
    }],
  });
}

/** `<table>` → laid out, rendered to SVG, and pushed as one inline-box paragraph. */
function handleTable(tableEl: Element, para: ParagraphStyle, run: RunStyle, ctx: Ctx): void {
  if (ctx.tableDepth + 1 > ctx.opts.maxTableDepth) {
    flattenTable(tableEl, para, run, ctx);
    return;
  }
  const captionEl = Array.from(tableEl.children).find((c) => c.tagName.toLowerCase() === 'caption');
  if (captionEl) {
    const buffer: TextRun[] = [];
    for (const node of Array.from(captionEl.childNodes)) appendInline(node, { ...run, fontWeight: 'bold' }, buffer, false, ctx);
    if (hasContent(buffer)) {
      ctx.out.push({
        style: { ...para, alignment: 'center', spaceAfter: Math.round(ctx.opts.baseSize * 0.3) },
        children: mergeAdjacent(buffer),
      });
    }
  }

  const tableFrame = buildTableFrame(tableEl, ctx);
  if (!tableFrame) {
    ctx.col.warn('table-empty', 'table', 'no rows with cells — dropped');
    return;
  }

  let width: number, height: number, svg: string;
  try {
    // A table is laid out and rendered right here, during conversion — unlike
    // the rest of the document, which stays plain data until the caller's own
    // layoutTextFrame() call. 'substitute' keeps one unregistered cell font
    // from failing the whole document; a real @vyaz/converters consumer should still
    // register every family it cares about before calling htmlToTextFrame.
    const result = layoutTableFrame(tableFrame, { mode: ctx.opts.mode, onMissingFont: 'substitute' });
    // cells may hold inline boxes of their own (images, svg, nested tables)
    svg = renderTableToSVG(result, { inlineBoxes: ctx.inlineBoxes });
    width = result.width;
    height = result.height;
  } catch (e) {
    ctx.col.warn('table-render-failed', 'table', `layout/render failed: ${String((e as Error)?.message ?? e)}`);
    return;
  }

  const id = `table-${ctx.idSeq.n++}`;
  ctx.inlineBoxes[id] = svg;
  ctx.out.push({
    style: { ...para, spaceAfter: Math.round(ctx.opts.baseSize * 0.75) },
    children: [{
      type: 'inline-box',
      text: '￼',
      fontFamily: ctx.opts.baseFamily,
      fontSize: ctx.opts.baseSize,
      fontWeight: 'normal',
      fontStyle: 'normal',
      color: '#000000',
      inlineWidget: { width, height, id },
    }],
  });
}

/** Walk `el`'s children, emitting paragraphs into `ctx.out`. */
function processChildren(
  el: Element,
  para: ParagraphStyle,
  run: RunStyle,
  pre: boolean,
  ctx: Ctx,
): void {
  let buffer: TextRun[] = [];
  const flush = () => {
    emitParagraphs(buffer, para, para, ctx);
    buffer = [];
  };

  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === NODE_TEXT) {
      appendInline(node, run, buffer, pre, ctx);
      continue;
    }
    if (node.nodeType !== NODE_ELEMENT) continue;

    const child = node as Element;
    const tag = child.tagName.toLowerCase();

    if (tag in DROPPED) {
      ctx.col.drop(child, DROPPED[tag]);
      continue;
    }
    if (isInline(tag) || isCustomElement(tag)) {
      appendInline(child, run, buffer, pre, ctx);
      continue;
    }
    if (LIST.has(tag)) {
      flush();
      walkList(child, para, run, ctx, 0);
      continue;
    }
    if (tag === 'li') {
      // a stray <li> outside a list — treat as a level-0 bullet
      flush();
      walkListItem(child, { type: 'bullet', level: 0 }, para, run, ctx);
      continue;
    }
    if (tag === 'table') {
      flush();
      handleTable(child, para, run, ctx);
      continue;
    }
    if (tag === 'hr') {
      flush();
      const spacing = Math.round(ctx.opts.baseSize * 0.75);
      ctx.out.push({
        style: { ...para, spaceBefore: spacing, spaceAfter: spacing },
        children: [],
        rule: { thickness: 1, color: '#dddddd' },
      });
      continue;
    }
    if (BLOCK_TEXT.has(tag)) {
      flush();
      const d = derive(tag, para, run, child, ctx.opts);
      processChildren(child, d.para, d.run, d.pre, ctx);
      continue;
    }
    if (BLOCK_CONTAINER.has(tag)) {
      flush();
      if (tag === 'fieldset' && ctx.opts.controls === 'svg') { handleFieldset(child, para, run, ctx); continue; }
      processChildren(child, containerPara(tag, child, para, ctx.opts), run, pre, ctx);
      continue;
    }
    if (tag === 'details') {
      flush();
      handleDetails(child, para, run, pre, ctx);
      continue;
    }
    if (tag === 'dialog') {
      flush();
      if (child.hasAttribute?.('open')) processChildren(child, para, run, pre, ctx);
      else ctx.col.drop(child, 'closed <dialog> is not rendered');
      continue;
    }
    if (TRANSPARENT.has(tag) || tag === 'summary') {
      flush();
      let p = para;
      if (child.hasAttribute?.('align')) { p = { ...para }; applyAlignAttr(p, child); }
      processChildren(child, p, run, pre, ctx);
      continue;
    }

    // Unknown tag.
    if (ctx.opts.onUnsupported === 'throw') {
      throw new Error(`@vyaz/converters: no mapping for <${tag}>`);
    }
    if (ctx.opts.onUnsupported === 'drop') {
      ctx.col.drop(child, 'no mapping');
      continue;
    }
    // 'placeholder' → treat as transparent
    flush();
    processChildren(child, para, run, pre, ctx);
  }

  flush();
}

/**
 * `<details>`: the summary as a paragraph led by a disclosure triangle
 * (▸ closed, ▾ open). A closed element shows only its summary, as a browser
 * does, unless `details: 'expand'`.
 */
function handleDetails(el: Element, para: ParagraphStyle, run: RunStyle, pre: boolean, ctx: Ctx): void {
  const open = el.hasAttribute?.('open') || ctx.opts.details === 'expand';
  const summary = Array.from(el.children).find((c) => c.tagName.toLowerCase() === 'summary');
  const buffer: TextRun[] = [];
  if (ctx.opts.controls === 'svg') pushIcon('disclosure', disclosureIcon(run.fontSize, open, run.color), run, buffer, ctx);
  else buffer.push(mkRun(open ? '▾ ' : '▸ ', run));
  if (summary) for (const n of Array.from(summary.childNodes)) appendInline(n, run, buffer, pre, ctx);
  else buffer.push(mkRun('Details', run));
  if (ctx.opts.controls === 'svg') trimAfterIcon(buffer);
  emitParagraphs(buffer, para, para, ctx);

  const body = Array.from(el.childNodes).filter((n) => n !== summary);
  if (open) {
    // Walk the body as if it were a container of its own (no indent — a browser gives it none).
    const holder = { childNodes: body } as unknown as Element;
    processChildren(holder, para, run, pre, ctx);
  } else if (body.some((n) => n.nodeType === NODE_ELEMENT || (n.nodeValue ?? '').trim() !== '')) {
    ctx.col.warn('details-collapsed', 'details', "closed <details> — body hidden as in a browser (details: 'expand' shows it)");
  }
}

/**
 * Push `buffer` as one paragraph — or, under `hardBreak: 'paragraph'`, one per
 * `<br>`-separated piece: the first with `style`, the rest with `cont`, inner
 * edges without paragraph spacing. Returns `true` when anything was pushed.
 */
function emitParagraphs(buffer: TextRun[], style: ParagraphStyle, cont: ParagraphStyle, ctx: Ctx): boolean {
  const groups: TextRun[][] = [[]];
  for (const r of buffer) {
    if (BREAKS.has(r)) groups.push([]);
    else groups[groups.length - 1].push(r);
  }
  const kept = groups.filter(hasContent);
  kept.forEach((g, i) => {
    const s: ParagraphStyle = { ...(i === 0 ? style : cont) };
    if (kept.length > 1) {
      if (i > 0) s.spaceBefore = 0;
      if (i < kept.length - 1) s.spaceAfter = 0;
    }
    ctx.out.push({ style: s, children: mergeAdjacent(g) });
  });
  return kept.length > 0;
}

/** Coalesce consecutive runs that carry an identical style. `inline-box` runs
 *  carry an `inlineWidget` and a placeholder `￼` — never fold one into a
 *  neighbour, or the widget is lost and the text is corrupted. */
function mergeAdjacent(runs: TextRun[]): TextRun[] {
  const out: TextRun[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.type !== 'inline-box' && r.type !== 'inline-box' && sameStyle(last, r)) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}
function sameStyle(a: TextRun, b: TextRun): boolean {
  return a.fontFamily === b.fontFamily && a.fontSize === b.fontSize &&
    a.fontWeight === b.fontWeight && a.fontStyle === b.fontStyle && a.color === b.color &&
    a.backgroundColor === b.backgroundColor && a.underline === b.underline &&
    a.strikethrough === b.strikethrough && a.script === b.script &&
    a.letterSpacing === b.letterSpacing && a.textTransform === b.textTransform &&
    a.decorationFontSize?.underline === b.decorationFontSize?.underline &&
    a.decorationFontSize?.strikethrough === b.decorationFontSize?.strikethrough &&
    sameData(a.data, b.data);
}
/** Run metadata (`href`, `title`, …) must match too, or merging would smear a link over its neighbour. */
function sameData(a: Record<string, string> | undefined, b: Record<string, string> | undefined): boolean {
  if (a === b) return true;
  const ka = a ? Object.keys(a) : [];
  const kb = b ? Object.keys(b) : [];
  return ka.length === kb.length && ka.every((k) => a![k] === b?.[k]);
}

/**
 * Trim leading / trailing spaces on each paragraph — but not in `pre`, where
 * whitespace is significant — and drop paragraphs left with no real content.
 */
function trimParagraphs(out: Paragraph[]): Paragraph[] {
  for (const p of out) {
    if (p.style.whiteSpace === 'pre' || p.style.whiteSpace === 'pre-wrap') continue;
    if (p.children[0]) p.children[0].text = p.children[0].text.replace(/^[ \t]+/, '');
    const last = p.children[p.children.length - 1];
    if (last) last.text = last.text.replace(/[ \t]+$/, '');
  }
  // A `rule` paragraph (<hr>) is content-less by design — never filtered.
  return out.filter((p) => p.rule || (p.children.length > 0 && p.children.some((r) => r.text !== '')));
}

export function walk(
  root: Element,
  opts: ResolvedOptions,
  col: Collector,
  inlineBoxes: Record<string, string>,
): Paragraph[] {
  const out: Paragraph[] = [];
  const ctx: Ctx = {
    opts, col, out, inlineBoxes, idSeq: { n: 0 },
    qDepth: { n: 0 }, nobr: { n: 0 }, skip: new WeakSet(), tableDepth: 0,
  };
  processChildren(root, baseParaStyle(), baseRunStyle(opts), false, ctx);
  return trimParagraphs(out);
}
