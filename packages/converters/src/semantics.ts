/**
 * semantics.ts — small, DOM-light helpers that turn HTML semantics into what
 * the TextFrame model can hold: language-aware quote marks, legacy `<font>`
 * attributes, Unicode bidi controls, generated `<meter>`/`<progress>` bars.
 */

// ── <q> ──────────────────────────────────────────────────────────────────

/** [open, close, nested open, nested close] per primary language subtag (CLDR delimiters). */
const QUOTES: Record<string, [string, string, string, string]> = {
  en: ['“', '”', '‘', '’'],
  ru: ['«', '»', '„', '“'],
  uk: ['«', '»', '„', '“'],
  be: ['«', '»', '„', '“'],
  de: ['„', '“', '‚', '‘'],
  cs: ['„', '“', '‚', '‘'],
  fr: ['«', '»', '“', '”'],
  es: ['«', '»', '“', '”'],
  it: ['«', '»', '“', '”'],
  pt: ['«', '»', '“', '”'],
  pl: ['„', '”', '«', '»'],
  nl: ['“', '”', '‘', '’'],
  sv: ['”', '”', '’', '’'],
  fi: ['”', '”', '’', '’'],
  ja: ['「', '」', '『', '』'],
  zh: ['“', '”', '‘', '’'],
  ko: ['“', '”', '‘', '’'],
};

/** Closest `lang` attribute on `el` or an ancestor. */
function langOf(el: Element): string | undefined {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const l = e.getAttribute?.('lang');
    if (l) return l;
  }
  return undefined;
}

/** Quote marks for a `<q>` at nesting `depth` (0 = outermost). */
export function quoteMarks(el: Element, depth: number, fallbackLang: string): [string, string] {
  const lang = (langOf(el) ?? fallbackLang).toLowerCase().split(/[-_]/)[0];
  const q = QUOTES[lang] ?? QUOTES.en;
  return depth % 2 === 0 ? [q[0], q[1]] : [q[2], q[3]];
}

// ── <font> ───────────────────────────────────────────────────────────────

/** HTML legacy font sizes 1–7 in px at a 16 px base (Chrome's table). */
const LEGACY_SIZES = [10, 13, 16, 18, 24, 32, 48];

/** `<font size>` → px, scaled to `baseSize`. `"+1"`/`"-2"` are relative to 3. */
export function legacyFontSize(raw: string | null | undefined, baseSize: number): number | undefined {
  const m = /^\s*([+-]?)(\d+)/.exec(raw ?? '');
  if (!m) return undefined;
  let n = Number(m[2]);
  if (m[1] === '+') n = 3 + n;
  else if (m[1] === '-') n = 3 - n;
  n = Math.min(7, Math.max(1, n));
  return (LEGACY_SIZES[n - 1] * baseSize) / 16;
}

/** `<font color>`: a colour keyword / `#hex`, or bare legacy hex (`ff0000`). */
export function legacyColor(raw: string | null | undefined): string | undefined {
  const c = (raw ?? '').trim();
  if (/^#?[0-9a-f]{6}$/i.test(c) || /^#[0-9a-f]{3}$/i.test(c)) return c.startsWith('#') ? c : `#${c}`;
  if (/^[a-z]{3,30}$/i.test(c)) return c;
  return undefined;
}

// ── bidi ─────────────────────────────────────────────────────────────────

/**
 * Unicode controls equivalent to an element's `dir` (UAX #9): `<bdo>` is an
 * override (LRO/RLO … PDF); `<bdi>` and any `dir` attribute are an isolate
 * (LRI/RLI/FSI … PDI). `undefined` when the element changes nothing.
 */
export function bidiControls(tag: string, dirAttr: string | null | undefined): [string, string] | undefined {
  const dir = (dirAttr ?? '').trim().toLowerCase();
  if (tag === 'bdo') {
    if (dir === 'rtl') return ['\u202E', '\u202C'];
    if (dir === 'ltr') return ['\u202D', '\u202C'];
    return undefined;
  }
  if (dir === 'rtl') return ['\u2067', '\u2069'];
  if (dir === 'ltr') return ['\u2066', '\u2069'];
  if (dir === 'auto' || tag === 'bdi') return ['\u2068', '\u2069'];
  return undefined;
}

// ── custom elements ──────────────────────────────────────────────────────

/** A valid custom-element name contains a hyphen; browsers render one as an inline span. */
export function isCustomElement(tag: string): boolean {
  return /^[a-z][a-z0-9._]*-[a-z0-9._-]*$/.test(tag);
}

// ── <meter> / <progress> ────────────────────────────────────────────────

function num(el: Element, name: string, dflt: number): number {
  const v = Number.parseFloat(el.getAttribute?.(name) ?? '');
  return Number.isFinite(v) ? v : dflt;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const f = (n: number): string => String(Math.round(n * 100) / 100);

function bar(w: number, h: number, frac: number | undefined, fill: string): string {
  const r = f(h / 4);
  const track = `<rect x="0.5" y="0.5" width="${f(w - 1)}" height="${f(h - 1)}" rx="${r}" fill="#efefef" stroke="#b2b2b2"/>`;
  if (frac === undefined || frac <= 0) return track;
  return track + `<rect x="1" y="1" width="${f((w - 2) * Math.min(1, frac))}" height="${f(h - 2)}" rx="${r}" fill="${fill}"/>`;
}

/** Colours for the meter's value region relative to `optimum`: good, sub-optimal, bad. */
const METER_FILLS = ['#2e7d32', '#f9a825', '#c62828'];

/**
 * `<meter>` → `{ width, height, svg }`: a 5 em × 1 em gauge (Chrome's default
 * box) filled to `value` within `min`..`max`, coloured by the HTML spec's
 * low / high / optimum regions.
 */
export function meterSvg(el: Element, em: number): { width: number; height: number; svg: string } {
  const { frac, region } = meterState(el);
  const width = Math.round(em * 5);
  const height = Math.round(em);
  return { width, height, svg: bar(width, height, frac, METER_FILLS[region]) };
}

/**
 * A `<meter>`'s fill fraction and how far its value region is from the
 * optimum's (HTML spec: 0 = optimum region, 1 = sub-optimal, 2 = even less good).
 */
export function meterState(el: Element): { frac: number; region: 0 | 1 | 2 } {
  const min = num(el, 'min', 0);
  const max = Math.max(min, num(el, 'max', 1));
  const value = clamp(num(el, 'value', 0), min, max);
  const low = clamp(num(el, 'low', min), min, max);
  const high = clamp(num(el, 'high', max), low, max);
  const optimum = clamp(num(el, 'optimum', (min + max) / 2), min, max);
  const region = (v: number) => (v < low ? 0 : v > high ? 2 : 1);
  const dist = Math.abs(region(value) - region(optimum)) as 0 | 1 | 2;
  const frac = max > min ? (value - min) / (max - min) : 1;
  return { frac, region: dist };
}

/**
 * `<progress>` → a 10 em × 1 em bar. No `value` = indeterminate (track only).
 */
export function progressSvg(el: Element, em: number): { width: number; height: number; svg: string } {
  const width = Math.round(em * 10);
  const height = Math.round(em);
  return { width, height, svg: bar(width, height, progressState(el), '#1a73e8') };
}

/** A `<progress>`'s fill fraction; `undefined` when it has no `value` (indeterminate). */
export function progressState(el: Element): number | undefined {
  const maxRaw = num(el, 'max', 1);
  const max = maxRaw > 0 ? maxRaw : 1;
  if (el.getAttribute?.('value') == null) return undefined;
  return clamp(num(el, 'value', 0), 0, max) / max;
}
