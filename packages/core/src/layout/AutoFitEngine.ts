/**
 * AutoFitEngine.ts — proportional font-size scaling (autofit).
 *
 * Algorithm: binary search for scale in [0.0, 1.0].
 * For each candidate scale: temporarily scale fontSize,
 * run full layout, check whether the result fits in
 * maxWidth × maxHeight.
 *
 * Proportions are preserved: every TextRun's fontSize is multiplied
 * by the same scale, the visual hierarchy is unchanged.
 * inlineWidget dimensions are NOT scaled (images keep their size).
 */

import type { TextFrame } from '../types/Document.js';

/** Autofit options */
export interface AutoFitOptions {
  minScale?: number;       // minimum scale (default 0.1)
  tolerance?: number;      // binary search tolerance (default 0.01)
  maxIterations?: number;  // max iterations (default 50)
}

/** Autofit result */
export interface AutoFitResult {
  scaleFactor: number;     // 0.0 … 1.0
}

/**
 * Apply a scale factor to all fontSize values in the document.
 * inlineWidget dimensions are NOT scaled.
 * Returns a NEW document (does not mutate the original).
 *
 * Sizes are rounded to two decimals — what a caller re-deriving the size from
 * `scale` would get. Autofit measures through {@link applyScaleExact} instead: see
 * there for why the rounded size is the wrong one to measure.
 */
export function applyScale(
  doc: TextFrame,
  scale: number,
): TextFrame {
  return scaleFontSizes(doc, scale, true);
}

/**
 * Same as {@link applyScale}, but leaves the scaled sizes exact.
 *
 * Autofit probes candidates with this. `applyScale` can round a candidate *down* —
 * an authored 13.3333px at 94% becomes 12.53px (9.3975pt) instead of 12.5333px
 * (9.4pt) — so a candidate that does not fit at the size it names gets measured as
 * if it were smaller, and 0.003 of a unit is enough to flip a line break once glyph
 * advances sit on a 1/8pt grid. Measuring the unrounded size keeps the fit decision
 * about the size the caller actually renders.
 *
 * @internal
 */
export function applyScaleExact(
  doc: TextFrame,
  scale: number,
): TextFrame {
  return scaleFontSizes(doc, scale, false);
}

/**
 * {@link applyScaleExact} for many scales of one document: the JSON-equivalent
 * deep clone is taken once, and each call builds only the paragraph / run
 * objects whose `fontSize` it changes (copy-on-write over the shared clone).
 * The returned frames are not to be mutated — they share untouched sub-objects
 * with each other.
 *
 * @internal
 */
export function exactScaler(doc: TextFrame): (scale: number) => TextFrame {
  const base = jsonClone(doc);
  return (scale: number): TextFrame => {
    const paragraphs = new Array(base.paragraphs.length);
    for (let i = 0; i < base.paragraphs.length; i++) {
      const p = base.paragraphs[i];
      const children = new Array(p.children.length);
      for (let j = 0; j < p.children.length; j++) {
        const run = p.children[j];
        children[j] = typeof run.fontSize === 'number' ? { ...run, fontSize: run.fontSize * scale } : run;
      }
      paragraphs[i] = { ...p, children };
    }
    const out: TextFrame = { ...base, paragraphs };
    if (base.defaultStyle?.fontSize) {
      out.defaultStyle = { ...base.defaultStyle, fontSize: base.defaultStyle.fontSize * scale };
    }
    return out;
  };
}

function scaleFontSizes(
  doc: TextFrame,
  scale: number,
  round: boolean,
): TextFrame {
  const clone = jsonClone(doc);
  const scaled = (size: number): number =>
    round ? Math.round(size * scale * 100) / 100 : size * scale;

  for (const paragraph of clone.paragraphs) {
    for (const run of paragraph.children) {
      if (typeof run.fontSize === 'number') {
        run.fontSize = scaled(run.fontSize);
      }
    }
  }

  if (clone.defaultStyle?.fontSize) {
    clone.defaultStyle.fontSize = scaled(clone.defaultStyle.fontSize);
  }

  return clone;
}

// ── JSON-equivalent deep clone ─────────────────────────────────────────

/** Thrown inside {@link cloneValue} when the input needs real JSON semantics. */
const BAIL: unique symbol = Symbol('bail');
const MAX_DEPTH = 64;

/**
 * Exactly `JSON.parse(JSON.stringify(value))` for plain data — undefined /
 * function / symbol properties dropped (`null` in arrays), non-finite numbers
 * and `-0` turned into `null` / `0` — without the string round trip. Anything
 * else (a class instance, `toJSON`, a `__proto__` key, deep nesting, a cycle)
 * takes the JSON round trip itself, errors included.
 */
function jsonClone<T>(value: T): T {
  try {
    return cloneValue(value, 0) as T;
  } catch (e) {
    if (e !== BAIL) throw e;
    return JSON.parse(JSON.stringify(value)) as T;
  }
}

function cloneValue(v: unknown, depth: number): unknown {
  switch (typeof v) {
    case 'string':
    case 'boolean':
      return v;
    case 'number':
      return Number.isFinite(v) ? (v === 0 ? 0 : v) : null;
    case 'object': {
      if (v === null) return null;
      if (depth > MAX_DEPTH) throw BAIL;
      if (Array.isArray(v)) {
        if (Object.getPrototypeOf(v) !== Array.prototype) throw BAIL;
        const out = new Array(v.length);
        for (let i = 0; i < v.length; i++) {
          const e = v[i];
          const t = typeof e;
          out[i] = e === undefined || t === 'function' || t === 'symbol' ? null : cloneValue(e, depth + 1);
        }
        return out;
      }
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw BAIL;
      if (typeof (v as { toJSON?: unknown }).toJSON === 'function') throw BAIL;
      const out: Record<string, unknown> = {};
      const keys = Object.keys(v as object);
      for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === '__proto__') throw BAIL;
        const e = (v as Record<string, unknown>)[k];
        const t = typeof e;
        if (e === undefined || t === 'function' || t === 'symbol') continue;
        out[k] = cloneValue(e, depth + 1);
      }
      return out;
    }
    default:
      // undefined / function / symbol at the top level, bigint
      throw BAIL;
  }
}

/**
 * Find the optimal scale factor for a document.
 *
 * @param doc — source document
 * @param layoutFn — layout(doc) → { height: number; width: number }
 * @param config — autofit maxWidth/maxHeight
 * @param options — search precision
 */
export function findScale(
  doc: TextFrame,
  layoutFn: (scaledDoc: TextFrame) => { height: number; width: number },
  config: { maxWidth: number; maxHeight: number },
  options?: AutoFitOptions,
): AutoFitResult {
  const minScale = options?.minScale ?? 0.1;
  const tolerance = options?.tolerance ?? 0.01;
  const maxIterations = options?.maxIterations ?? 50;
  const maxHeight = config.maxHeight;
  const maxWidth = config.maxWidth;

  // Check original size
  const origResult = layoutFn(doc);
  if (origResult.height <= maxHeight && origResult.width <= maxWidth) {
    return { scaleFactor: 1 };
  }

  // Binary search
  let lo = minScale;
  let hi = 1.0;
  let best = minScale;

  for (let iter = 0; iter < maxIterations; iter++) {
    const mid = (lo + hi) / 2;
    const scaledDoc = applyScale(doc, mid);
    const result = layoutFn(scaledDoc);

    if (result.height <= maxHeight && result.width <= maxWidth) {
      // scale is valid — try larger
      best = mid;
      lo = mid + tolerance / 2;
    } else {
      // scale is invalid — try smaller
      hi = mid - tolerance / 2;
    }

    if (hi - lo < tolerance) break;
  }

  return { scaleFactor: Math.round(best * 100) / 100 };
}