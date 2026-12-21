/**
 * controls.ts — form-control and disclosure icons drawn as inline-box SVG, in
 * the shape Chrome paints them (its default "Fluent" form controls).
 *
 * Every icon is authored at the run's font size: Chrome's 13 px checkbox at a
 * 16 px font becomes 0.8125 em. The box includes the UA margins, so the
 * spacing to the neighbouring text matches too; its bottom edge sits on the
 * baseline (`InlineWidget.baselineOffset` 0).
 *
 * Colours: Chrome's light-scheme defaults — border #767676, accent #0075ff,
 * disabled controls at 30–40 % strength.
 */

/** One drawn icon: reserve `width` × `height` on the line, paint `svg`. */
export interface ControlIcon {
  width: number;
  height: number;
  svg: string;
  /** How far the box's bottom edge sits below the text baseline (`InlineWidget.baselineOffset`). */
  baseline?: number;
}

/** Text width in px for `text` at `size` px in `family` — supplied by the walker (core layout, or an estimate). */
export type MeasureText = (text: string, family: string, size: number) => number;

const ACCENT = '#0075ff';
const BORDER = '#767676';
const DISABLED_BORDER = '#c5c5c5';
const DISABLED_FILL = '#e5e5e5';
const DISABLED_MARK = '#a0a0a0';

const r2 = (n: number): string => String(Math.round(n * 100) / 100);

/** px per CSS px of Chrome's 16 px-font defaults. */
const unit = (fontSize: number): number => fontSize / 16;

/**
 * `<input type=checkbox>`: 13 × 13 box, 2 px corners, margin 3 px 3 px 3 px
 * 4 px — but the box bottom sits 1 px above the baseline, as Chrome paints
 * it (measured), not the 3 px its bottom margin suggests. Checked = accent
 * fill with a white tick.
 */
export function checkboxIcon(fontSize: number, checked: boolean, disabled = false): ControlIcon {
  const u = unit(fontSize);
  const ml = 4 * u, mr = 3 * u, mt = 3 * u, mb = 1 * u, s = 13 * u;
  const width = ml + s + mr;
  const height = mt + s + mb;
  const x = ml, y = mt;
  let svg: string;
  if (checked) {
    const fill = disabled ? DISABLED_FILL : ACCENT;
    const mark = disabled ? DISABLED_MARK : '#ffffff';
    const p = (fx: number, fy: number) => `${r2(x + fx * s)},${r2(y + fy * s)}`;
    svg = `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(s)}" height="${r2(s)}" rx="${r2(2 * u)}" fill="${fill}"/>` +
      `<polyline points="${p(0.22, 0.52)} ${p(0.42, 0.72)} ${p(0.79, 0.3)}" fill="none" stroke="${mark}" stroke-width="${r2(2 * u)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else {
    const b = u / 2; // half the 1 px border, so the stroke stays inside the box
    svg = `<rect x="${r2(x + b)}" y="${r2(y + b)}" width="${r2(s - 2 * b)}" height="${r2(s - 2 * b)}" rx="${r2(2 * u)}" fill="#ffffff" stroke="${disabled ? DISABLED_BORDER : BORDER}" stroke-width="${r2(u)}"/>`;
  }
  return { width, height, svg };
}

/**
 * `<input type=radio>`: 13 × 13 circle, margin 3 px 3 px 0 5 px. Selected =
 * accent ring with an accent dot.
 */
export function radioIcon(fontSize: number, checked: boolean, disabled = false): ControlIcon {
  const u = unit(fontSize);
  const ml = 5 * u, mr = 3 * u, mt = 3 * u, mb = 0, s = 13 * u;
  const width = ml + s + mr;
  const height = mt + s + mb;
  const cx = ml + s / 2, cy = mt + s / 2;
  const ring = disabled ? DISABLED_BORDER : checked ? ACCENT : BORDER;
  let svg = `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(s / 2 - u / 2)}" fill="#ffffff" stroke="${ring}" stroke-width="${r2(u)}"/>`;
  if (checked) svg += `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(s * 0.3)}" fill="${disabled ? DISABLED_MARK : ACCENT}"/>`;
  return { width, height, svg };
}

/**
 * `<summary>`'s disclosure triangle (the `disclosure-closed` / `-open`
 * marker): a filled triangle about 0.6 em across, then the marker's space.
 */
export function disclosureIcon(fontSize: number, open: boolean, color = '#000000'): ControlIcon {
  const size = fontSize * 0.6;
  const gap = fontSize * 0.4;
  const width = size + gap;
  const height = fontSize * 0.72;
  // centred on the middle of the x-height, like the glyph
  const cy = height - fontSize * 0.36;
  const pts = open
    ? [[0, cy - size * 0.42], [size, cy - size * 0.42], [size / 2, cy + size * 0.42]]
    : [[size * 0.1, cy - size / 2], [size * 0.1 + size * 0.84, cy], [size * 0.1, cy + size / 2]];
  const svg = `<polygon points="${pts.map(([x, y]) => `${r2(x)},${r2(y)}`).join(' ')}" fill="${color}"/>`;
  return { width, height, svg };
}

// ── Bars ──────────────────────────────────────────────────────────────────

/** Pill track `w` wide, 0.5 em tall, centred in a 1 em box; `fill` drawn from x0 to x1. */
function pillBar(w: number, fontSize: number, border: string, inset: number, fill?: { x0: number; x1: number; color: string; round: 'left' | 'both' }): string {
  const u = unit(fontSize);
  const h = 8 * u, y = 4 * u, r = h / 2, b = u / 2;
  let svg = `<rect x="${r2(b)}" y="${r2(y + b)}" width="${r2(w - 2 * b)}" height="${r2(h - 2 * b)}" rx="${r2(r - b)}" fill="#efefef" stroke="${border}" stroke-width="${r2(u)}"/>`;
  if (fill && fill.x1 - fill.x0 > 0.01) {
    const fy = y + inset, fh = h - 2 * inset, fr = fh / 2;
    const x0 = fill.x0 + inset, x1 = Math.min(fill.x1, w - inset);
    const fw = x1 - x0;
    if (fill.round === 'both' || fw <= 2 * fr) {
      svg += `<rect x="${r2(x0)}" y="${r2(fy)}" width="${r2(fw)}" height="${r2(fh)}" rx="${r2(Math.min(fr, fw / 2))}" fill="${fill.color}"/>`;
    } else {
      // round left cap, square right edge — as Chrome cuts the value fill
      svg += `<path d="M${r2(x0 + fr)},${r2(fy)}H${r2(x1)}V${r2(fy + fh)}H${r2(x0 + fr)}A${r2(fr)},${r2(fr)} 0 0 1 ${r2(x0 + fr)},${r2(fy)}Z" fill="${fill.color}"/>`;
    }
  }
  return svg;
}

/**
 * `<progress>`: 10 em × 1 em box, a 0.5 em pill track (#efefef, #b2b2b2
 * border) filled with the accent colour. Indeterminate = Chrome's animation
 * frozen mid-way: an accent pill over 64–84 % of the track. Sits 0.2 em
 * below the baseline (`vertical-align: -0.2em`).
 */
export function progressIcon(fontSize: number, frac: number | undefined): ControlIcon {
  const u = unit(fontSize);
  const width = 160 * u, height = 16 * u;
  const fill = frac === undefined
    ? { x0: width * 0.64, x1: width * 0.84, color: ACCENT, round: 'both' as const }
    : { x0: 0, x1: width * Math.max(0, Math.min(1, frac)), color: ACCENT, round: 'left' as const };
  return { width, height, baseline: 3.2 * u, svg: pillBar(width, fontSize, '#b2b2b2', 0, fill) };
}

/** Chrome's meter fills: optimum, sub-optimal, even-less-good. */
export const METER_COLORS = ['#107c10', '#ffb900', '#d83b01'] as const;

/** `<meter>`: 5 em × 1 em, a #cacaca-bordered pill with the fill inset by the border. */
export function meterIcon(fontSize: number, frac: number, region: 0 | 1 | 2): ControlIcon {
  const u = unit(fontSize);
  const width = 80 * u, height = 16 * u;
  const fill = { x0: 0, x1: u + (width - 2 * u) * Math.max(0, Math.min(1, frac)), color: METER_COLORS[region], round: 'left' as const };
  return { width, height, baseline: 3.2 * u, svg: pillBar(width, fontSize, '#cacaca', u, fill) };
}

/** `<input type=range>`: 129 × 16 with 2 px margins, 0.5 em track filled to the thumb, 15 px accent thumb. */
export function rangeIcon(fontSize: number, frac: number, disabled = false): ControlIcon {
  const u = unit(fontSize);
  const m = 2 * u, w = 129 * u, h = 16 * u;
  const thumb = 15 * u;
  const cx = thumb / 2 + (w - thumb) * Math.max(0, Math.min(1, frac));
  const accent = disabled ? DISABLED_MARK : ACCENT;
  const track = pillBar(w, fontSize, '#b2b2b2', 0, { x0: 0, x1: cx, color: accent, round: 'left' });
  const svg = `<g transform="translate(${r2(m)} ${r2(m)})">${track}<circle cx="${r2(cx)}" cy="${r2(h / 2)}" r="${r2(thumb / 2)}" fill="${accent}"/></g>`;
  return { width: w + 2 * m, height: h + 2 * m, svg };
}

// ── Boxes with text ───────────────────────────────────────────────────────

function escText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escAttr(s: string): string {
  return escText(s).replace(/"/g, '&quot;');
}

/** Chrome's control font is 13.333 px at a 16 px page font. */
const controlSize = (fontSize: number): number => (40 / 3) * unit(fontSize);

/**
 * Text clipped to an inner viewport (a nested `<svg>` clips without needing
 * a `clipPath` id).
 */
function clippedText(x: number, y: number, w: number, h: number, lines: string[], baseline: number, lineHeight: number, family: string, size: number, color: string): string {
  const t = lines.map((ln, i) => `<text x="0" y="${r2(baseline + i * lineHeight)}" font-family="${escAttr(family)}" font-size="${r2(size)}" fill="${color}" xml:space="preserve">${escText(ln)}</text>`).join('');
  return `<svg x="${r2(x)}" y="${r2(y)}" width="${r2(Math.max(0, w))}" height="${r2(Math.max(0, h))}">${t}</svg>`;
}

/** A bordered box: 1 px border drawn inside the box. */
function box(w: number, h: number, u: number, rx: number, fill: string, stroke: string): string {
  const b = u / 2;
  return `<rect x="${r2(b)}" y="${r2(b)}" width="${r2(w - u)}" height="${r2(h - u)}" rx="${r2(rx)}" fill="${fill}" stroke="${stroke}" stroke-width="${r2(u)}"/>`;
}

export interface TextFieldOptions {
  /** Visible value (already masked for passwords). */
  text: string;
  /** `text` is the placeholder — drawn grey. */
  placeholder?: boolean;
  /** `size` attribute (characters); Chrome's default is 20. */
  size?: number;
  family: string;
  disabled?: boolean;
  /** An icon drawn at the right edge (date / time pickers). */
  icon?: 'calendar' | 'clock';
}

/**
 * Text `<input>`: 7 px per `size` character + 13 px (Chrome's formula at its
 * 13.333 px Arial), 21 px tall, 1 px #767676 border with 2 px corners, text
 * inset 4 px, baseline 6 px above the bottom edge.
 */
export function textFieldIcon(fontSize: number, o: TextFieldOptions): ControlIcon {
  const u = unit(fontSize);
  const width = (7 * (o.size && o.size > 0 ? o.size : 20) + 13) * u;
  const height = 21 * u;
  const fs = controlSize(fontSize);
  const color = o.disabled ? '#6d6d6d' : o.placeholder ? '#757575' : '#000000';
  let svg = box(width, height, u, 2 * u, o.disabled ? '#fafafa' : '#ffffff', o.disabled ? DISABLED_BORDER : BORDER);
  const iconW = o.icon ? 16 * u : 0;
  svg += clippedText(4 * u, 2 * u, width - 8 * u - iconW, height - 4 * u, [o.text], height - 6 * u - 2 * u, 0, o.family, fs, color);
  if (o.icon === 'calendar') {
    const x = width - 4 * u - 12 * u, y = (height - 13 * u) / 2;
    svg += `<rect x="${r2(x + u)}" y="${r2(y + 2 * u)}" width="${r2(10 * u)}" height="${r2(10 * u)}" rx="${r2(u)}" fill="none" stroke="#000" stroke-width="${r2(1.2 * u)}"/>` +
      `<rect x="${r2(x + u)}" y="${r2(y + 2 * u)}" width="${r2(10 * u)}" height="${r2(2.5 * u)}" fill="#000"/>` +
      `<rect x="${r2(x + 3 * u)}" y="${r2(y)}" width="${r2(1.2 * u)}" height="${r2(3 * u)}" fill="#000"/><rect x="${r2(x + 7.8 * u)}" y="${r2(y)}" width="${r2(1.2 * u)}" height="${r2(3 * u)}" fill="#000"/>`;
  } else if (o.icon === 'clock') {
    const cx = width - 4 * u - 6 * u, cy = height / 2;
    svg += `<circle cx="${r2(cx)}" cy="${r2(cy)}" r="${r2(5.5 * u)}" fill="none" stroke="#000" stroke-width="${r2(1.2 * u)}"/>` +
      `<polyline points="${r2(cx)},${r2(cy - 3.5 * u)} ${r2(cx)},${r2(cy)} ${r2(cx + 2.5 * u)},${r2(cy + 1.5 * u)}" fill="none" stroke="#000" stroke-width="${r2(1.2 * u)}"/>`;
  }
  return { width, height, baseline: 6 * u, svg };
}

/**
 * `<select>`: the chosen option in a 1 px bordered box (4 px corners), 19 px
 * tall, as wide as the widest option + 18.5 px, with Chrome's bold chevron
 * inside at the right.
 */
export function selectIcon(fontSize: number, text: string, widest: number, family: string, measure: MeasureText, disabled = false): ControlIcon {
  const u = unit(fontSize);
  const fs = controlSize(fontSize);
  const width = Math.max(widest, measure(text, family, fs)) + 18.5 * u;
  const height = 19 * u;
  let svg = box(width, height, u, 4 * u, '#ffffff', disabled ? DISABLED_BORDER : BORDER);
  svg += clippedText(4 * u, u, width - 18 * u, height - 2 * u, [text], height - 5 * u - u, 0, family, fs, disabled ? '#6d6d6d' : '#000000');
  // chevron: 8.5 px wide, 2.2 px stroke, ending 2.5 px from the right edge
  const cx = width - 6.75 * u, cy = height / 2 + 0.3 * u;
  svg += `<polyline points="${r2(cx - 3.6 * u)},${r2(cy - 1.9 * u)} ${r2(cx)},${r2(cy + 1.9 * u)} ${r2(cx + 3.6 * u)},${r2(cy - 1.9 * u)}" fill="none" stroke="${disabled ? DISABLED_MARK : '#000000'}" stroke-width="${r2(2.2 * u)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  return { width, height, baseline: 5 * u, svg };
}

/**
 * `<button>` / `<input type=submit|reset|button>`: #efefef face, 1 px
 * #767676 border, 3 px corners, padding 1 px 6 px around 13.333 px text, 21 px
 * tall, baseline 6 px above the bottom.
 */
export function buttonIcon(fontSize: number, label: string, family: string, measure: MeasureText, disabled = false): ControlIcon {
  const u = unit(fontSize);
  const fs = controlSize(fontSize);
  const tw = measure(label, family, fs);
  const width = tw + 16 * u;
  const height = 21 * u;
  let svg = box(width, height, u, 3 * u, disabled ? '#f5f5f5' : '#efefef', disabled ? DISABLED_BORDER : BORDER);
  svg += `<text x="${r2(8 * u)}" y="${r2(height - 6 * u)}" font-family="${escAttr(family)}" font-size="${r2(fs)}" fill="${disabled ? '#6d6d6d' : '#000000'}" xml:space="preserve">${escText(label)}</text>`;
  return { width, height, baseline: 6 * u, svg };
}

/**
 * `<textarea>`: `cols` × 0.6 em monospace characters + 21 px (padding,
 * border, the scrollbar gutter Chrome reserves), `rows` × 15 px + 6 px, 1 px
 * border with 2 px corners, the resize grip in the corner. Its bottom edge
 * sits on the baseline.
 */
export function textareaIcon(fontSize: number, text: string, placeholder: boolean, rows: number, cols: number, mono: string): ControlIcon {
  const u = unit(fontSize);
  const fs = controlSize(fontSize);
  const lineH = 15 * u;
  const width = cols * fs * 0.6 + 22 * u;
  const height = rows * lineH + 6 * u;
  let svg = box(width, height, u, 2 * u, '#ffffff', BORDER);
  const maxChars = Math.max(1, cols);
  const lines: string[] = [];
  for (const raw of text.split('\n')) {
    let rest = raw;
    do { lines.push(rest.slice(0, maxChars)); rest = rest.slice(maxChars); } while (rest.length);
  }
  svg += clippedText(3 * u, 3 * u, width - 21 * u, height - 6 * u, lines.slice(0, rows + 1), lineH * 0.78, lineH, mono, fs, placeholder ? '#757575' : '#000000');
  // resize grip: two diagonal strokes in the bottom-right corner
  const gx = width - 3 * u, gy = height - 3 * u;
  svg += `<path d="M${r2(gx - 7 * u)},${r2(gy)}L${r2(gx)},${r2(gy - 7 * u)}M${r2(gx - 3.5 * u)},${r2(gy)}L${r2(gx)},${r2(gy - 3.5 * u)}" stroke="#666666" stroke-width="${r2(u)}" stroke-linecap="round"/>`;
  return { width, height, baseline: 0, svg };
}

/** `<input type=color>`: 50 × 27 #efefef button with a 40 × 15 swatch. */
export function colorIcon(fontSize: number, color: string): ControlIcon {
  const u = unit(fontSize);
  const width = 50 * u, height = 27 * u;
  const swatch = /^#[0-9a-f]{6}$/i.test(color) ? color : '#000000';
  const svg = box(width, height, u, 3 * u, '#efefef', BORDER) +
    `<rect x="${r2(6.5 * u)}" y="${r2(6.5 * u)}" width="${r2(39 * u)}" height="${r2(14 * u)}" fill="${swatch}" stroke="#777777" stroke-width="${r2(u)}"/>`;
  return { width, height, baseline: 6 * u, svg };
}
