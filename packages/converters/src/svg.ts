/**
 * svg.ts — inline `<svg>` → a sanitized SVG fragment for an inline box.
 *
 * The input is untrusted HTML and the output is spliced into another SVG, so
 * this is a strict allowlist, not a blocklist: only plain drawing elements and
 * presentation attributes survive. Never kept: `<script>`, `<style>`,
 * `<foreignObject>`, animation (`<set>`/`<animate*>` can rewrite `href`),
 * `<a>` (unwrapped to its children), `<image>`, `on*` handlers, any reference
 * that is not a same-fragment `#id` (`href`, `url(…)`).
 *
 * `id`s are prefixed with the inline box's id so two converted SVGs (or a
 * converted SVG and the renderer's own `<defs>`) never collide; `#id`
 * references are rewritten to match.
 */

/** Allowed elements, keyed lower-case → canonical SVG casing. */
const ELEMENTS: Record<string, string> = Object.fromEntries(
  [
    'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc',
    'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
    'text', 'tspan', 'textPath',
    'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'marker',
  ].map((n) => [n.toLowerCase(), n]),
);

/** Elements whose children are kept while the element itself is not. */
const UNWRAP = new Set(['a', 'switch']);

/** Allowed attributes, keyed lower-case → canonical casing. */
const ATTRS: Record<string, string> = Object.fromEntries(
  [
    'id', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'fx', 'fy', 'fr',
    'width', 'height', 'd', 'points', 'pathLength', 'transform', 'viewBox', 'preserveAspectRatio',
    'fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
    'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-miterlimit', 'opacity',
    'color', 'visibility', 'display', 'vector-effect', 'paint-order', 'shape-rendering',
    'font-family', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline',
    'alignment-baseline', 'baseline-shift', 'letter-spacing', 'word-spacing', 'text-decoration',
    'dx', 'dy', 'rotate', 'textLength', 'lengthAdjust', 'startOffset',
    'clip-path', 'clip-rule', 'mask', 'clipPathUnits', 'maskUnits', 'maskContentUnits',
    'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod',
    'patternUnits', 'patternContentUnits', 'patternTransform',
    'markerWidth', 'markerHeight', 'markerUnits', 'refX', 'refY', 'orient',
    'marker-start', 'marker-mid', 'marker-end', 'href', 'xlink:href',
  ].map((n) => [n.toLowerCase(), n]),
);

/** Attributes that hold a reference — only `#id` is allowed. */
const HREF_ATTRS = new Set(['href', 'xlink:href']);

/** Properties allowed in a `style=""` attribute (same set as the presentation attributes). */
const STYLE_PROPS = new Set(Object.keys(ATTRS).filter((a) => a.includes('-') || ['fill', 'stroke', 'opacity', 'color', 'display', 'visibility', 'mask'].includes(a)));

const ID_RE = /^[A-Za-z_][\w.-]*$/;

function escapeText(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s: string): string {
  return escapeText(s).replace(/"/g, '&quot;');
}

/**
 * A value is safe when it carries nothing that can fetch or execute: no
 * `url(…)` other than `url(#id)`, no `javascript:`/`expression(`, no markup,
 * no CSS escapes or comments that could hide either.
 */
function safeValue(v: string, prefix: string): string | undefined {
  if (/[<>\\]|\/\*|javascript:|expression\s*\(|@import/i.test(v)) return undefined;
  let bad = false;
  const out = v.replace(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi, (_m, _q, ref: string) => {
    const id = ref.trim();
    if (!id.startsWith('#') || !ID_RE.test(id.slice(1))) { bad = true; return ''; }
    return `url(#${prefix}${id.slice(1)})`;
  });
  if (bad || /url\(/i.test(out.replace(/url\(#[\w.-]+\)/g, ''))) return undefined;
  return out;
}

function safeStyle(css: string, prefix: string): string | undefined {
  const kept: string[] = [];
  for (const chunk of css.split(';')) {
    const i = chunk.indexOf(':');
    if (i < 0) continue;
    const prop = chunk.slice(0, i).trim().toLowerCase();
    const val = safeValue(chunk.slice(i + 1).trim(), prefix);
    if (STYLE_PROPS.has(prop) && val) kept.push(`${prop}:${val}`);
  }
  return kept.length ? kept.join(';') : undefined;
}

/** Length attribute → px (`px`, unitless, `em`); `undefined` for `%` / `auto` / garbage. */
function lengthPx(raw: string | null | undefined, em: number): number | undefined {
  const m = /^\s*([\d.]+)\s*(px|em|pt)?\s*$/i.exec(raw ?? '');
  if (!m) return undefined;
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  const unit = (m[2] ?? 'px').toLowerCase();
  return unit === 'em' ? n * em : unit === 'pt' ? (n * 96) / 72 : n;
}

export interface SanitizedSvg {
  width: number;
  height: number;
  svg: string;
  /** Lower-case names of elements and attributes that were removed (deduplicated). */
  removed: string[];
}

/**
 * Sanitize an inline `<svg>` element into a fragment authored at
 * `width` × `height`. Size: `width`/`height` attributes, else the `viewBox`
 * aspect at that size, else the CSS default for a replaced element (300 × 150).
 */
export function sanitizeSvg(root: Element, em: number, idPrefix: string): SanitizedSvg {
  const removed = new Set<string>();
  const prefix = `${idPrefix}-`;

  const vb = (root.getAttribute('viewBox') ?? root.getAttribute('viewbox') ?? '').trim().split(/[\s,]+/).map(Number);
  const vbOk = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0;
  let width = lengthPx(root.getAttribute('width'), em);
  let height = lengthPx(root.getAttribute('height'), em);
  if (width === undefined && height === undefined) {
    if (vbOk) { width = vb[2]; height = vb[3]; } else { width = 300; height = 150; }
  } else if (width === undefined) {
    width = vbOk ? (height! * vb[2]) / vb[3] : 300;
  } else if (height === undefined) {
    height = vbOk ? (width * vb[3]) / vb[2] : 150;
  }
  width = Math.round(width!);
  height = Math.round(height!);

  const attrsOf = (el: Element, isRoot: boolean): string => {
    let out = '';
    for (const a of Array.from(el.attributes)) {
      const lname = a.name.toLowerCase();
      const name = ATTRS[lname];
      if (lname === 'style') {
        const st = safeStyle(a.value, prefix);
        if (st) out += ` style="${escapeAttr(st)}"`;
        else removed.add('style');
        continue;
      }
      if (!name) {
        if (lname !== 'xmlns' && lname !== 'xmlns:xlink' && lname !== 'version') removed.add(lname.startsWith('on') ? 'on*' : lname);
        continue;
      }
      if (isRoot && (name === 'width' || name === 'height' || name === 'x' || name === 'y')) continue;
      let value = a.value;
      if (HREF_ATTRS.has(lname)) {
        const id = value.trim();
        if (!id.startsWith('#') || !ID_RE.test(id.slice(1))) { removed.add(`${lname} (external)`); continue; }
        out += ` href="#${escapeAttr(prefix + id.slice(1))}"`;
        continue;
      }
      if (name === 'id') {
        if (!ID_RE.test(value)) { removed.add('id'); continue; }
        value = prefix + value;
      } else {
        const v = safeValue(value, prefix);
        if (v === undefined) { removed.add(lname); continue; }
        value = v;
      }
      out += ` ${name}="${escapeAttr(value)}"`;
    }
    return out;
  };

  const walk = (node: Node): string => {
    if (node.nodeType === 3) return escapeText(node.nodeValue ?? '');
    if (node.nodeType !== 1) return '';
    const el = node as Element;
    const lname = el.tagName.toLowerCase();
    const inner = () => Array.from(el.childNodes).map(walk).join('');
    if (UNWRAP.has(lname)) { removed.add(`<${lname}>`); return inner(); }
    const name = ELEMENTS[lname];
    if (!name || name === 'svg') {
      // A nested <svg> is a new viewport we don't size — drop it with the rest.
      removed.add(`<${lname}>`);
      return '';
    }
    return `<${name}${attrsOf(el, false)}>${inner()}</${name}>`;
  };

  const children = Array.from(root.childNodes).map(walk).join('');
  const svg = `<svg width="${width}" height="${height}"${attrsOf(root, true)}>${children}</svg>`;
  return { width, height, svg, removed: [...removed] };
}
