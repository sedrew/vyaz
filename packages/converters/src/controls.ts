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
}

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
 * `<select>`'s drop-down chevron: about 0.6 em wide, a 0.25 em gap before
 * it, vertically centred on the x-height.
 */
export function selectArrowIcon(fontSize: number, color = '#000000'): ControlIcon {
  const w = fontSize * 0.6;
  const gap = fontSize * 0.3;
  const width = gap + w;
  const height = fontSize * 0.7;
  const h = w * 0.55;
  const top = height / 2 - h / 2 + fontSize * 0.05;
  const svg = `<polyline points="${r2(gap + w * 0.12)},${r2(top)} ${r2(gap + w / 2)},${r2(top + h)} ${r2(gap + w * 0.88)},${r2(top)}" fill="none" stroke="${color}" stroke-width="${r2(fontSize * 0.1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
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
