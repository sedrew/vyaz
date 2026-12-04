/**
 * ShapeTables.ts — a precompiled shortcut for the `shape` measure profile.
 *
 * fontkit's `layout()` builds glyph-info objects, a shaping plan, and runs
 * every GSUB and GPOS lookup of the plan over the run — ~20–30 µs for a line
 * of Latin text. For most office / UI text the outcome is trivially
 * predictable: no GSUB lookup touches any glyph of the run, and the only GPOS
 * lookups that touch it are pair adjustments (kerning). Then the shaped
 * advance of glyph *i* is
 *
 *     advance(gᵢ) + value2(gᵢ₋₁, gᵢ) + value1(gᵢ, gᵢ₊₁)
 *
 * — a sum over adjacent glyph pairs. This module decides, per run, whether
 * that is the case, and if so computes the width from memoised tables:
 *
 *   - a static code point → script-class table (Latin / Cyrillic / Greek /
 *     Common, mark-free, no default-ignorables), so the script fontkit would
 *     detect — and with it the OpenType script / langsys and lookup list — is
 *     known without fontkit's Unicode trie;
 *   - per (font, script, features) *plan*: the feature set fontkit's default
 *     shaper enables (read from one real `layout()` call), a per-glyph
 *     "blocked" flag = the union of every coverage of every enabled GSUB
 *     lookup and every enabled non-pair GPOS lookup, and the ordered list of
 *     enabled pair-adjustment lookups (or fontkit's own `kern`-table
 *     processor, when GPOS has no `kern` for the script);
 *   - per plan, a lazily filled glyph-pair → (value1, value2) map, evaluated
 *     with fontkit's own PairPos semantics (first matching subtable of each
 *     lookup wins, lookups applied in lookup-index order, duplicates repeated).
 *
 * Anything outside that envelope — a blocked glyph, a mark, a code point
 * outside the classified ranges, a variation font whose kerning has device
 * deltas, a non-integer advance next to non-zero kerning, a font with `morx` —
 * returns `NaN` and the caller shapes with fontkit as before. Values are
 * reproduced in fontkit's own arithmetic (integer font units, same summation
 * order), so the result is bit-identical; `tests/shape-tables.test.ts`
 * checks that differentially against `layout()` on every fixture font.
 *
 * The plan reads fontkit internals (`_layoutEngine`, its GSUB / GPOS
 * processors' `selectScript` / `lookupsForFeatures`, restructure-decoded
 * subtables) and mirrors fontkit 2.0.4's shaper semantics — which is why
 * `fontkit` is pinned to exactly 2.0.4. Bumping it means re-running
 * `shape-tables.test.ts` (and ideally the system-font differential fuzz).
 */

import { advanceTableOf, type AdvanceTable } from './FontTables.js';

// ── Script classes ──────────────────────────────────────────────────────

const enum Sc { None = 0, Common = 1, Latin = 2, Cyrillic = 3, Greek = 4 }
const SCRIPT_TAGS = ['', 'zzzz', 'latn', 'cyrl', 'grek'];

let scriptClass: Uint8Array | null = null;
function buildScriptClass(): Uint8Array {
  const t = new Uint8Array(0x10000);
  const set = (a: number, b: number, c: Sc) => { for (let i = a; i <= b; i++) t[i] = c; };
  // Basic Latin (C0 controls excluded)
  set(0x20, 0x7e, Sc.Common);
  set(0x41, 0x5a, Sc.Latin);
  set(0x61, 0x7a, Sc.Latin);
  // Latin-1 Supplement — NBSP..¿ are Common except ª º; U+00AD is default-ignorable
  set(0xa0, 0xbf, Sc.Common);
  t[0xaa] = Sc.Latin;
  t[0xba] = Sc.Latin;
  t[0xad] = Sc.None;
  set(0xc0, 0x24f, Sc.Latin); // Latin-1 letters, Latin Extended-A/B
  t[0xd7] = Sc.Common;
  t[0xf7] = Sc.Common;
  // Greek letters (no tonos / punctuation, which mix Common in)
  set(0x391, 0x3a1, Sc.Greek);
  set(0x3a3, 0x3a9, Sc.Greek);
  set(0x3b1, 0x3c9, Sc.Greek);
  // Cyrillic + Supplement, minus the combining marks U+0483..U+0489
  set(0x400, 0x482, Sc.Cyrillic);
  set(0x48a, 0x52f, Sc.Cyrillic);
  // General Punctuation: spaces, dashes, quotes, bullets, ellipsis, per-mille…
  // (U+200B..U+200F, U+2028..U+202F, U+2060.. are ignorable / separators; U+2044 enables `frac`)
  set(0x2000, 0x200a, Sc.Common);
  set(0x2010, 0x2027, Sc.Common);
  set(0x2030, 0x205e, Sc.Common);
  t[0x2044] = Sc.None;
  set(0x20a0, 0x20bf, Sc.Common); // currency
  t[0x2116] = Sc.Common; // №
  t[0x2122] = Sc.Common; // ™
  return t;
}

// ── Plans ───────────────────────────────────────────────────────────────

/** Glyph-pair kerning key → `(v1 + 32768) · 65536 + (v2 + 32768)`, `NaN` = not exact. */
type PairMap = Map<number, number>;

interface Plan {
  /** 1 = some enabled lookup other than pair kerning can touch this glyph. */
  blocked: Uint8Array;
  /** Enabled GPOS pair-adjustment subtable lists, one per lookup application. */
  pairLookups: any[][];
  /** The `kern` table, when it (not GPOS) kerns this script. */
  kernTable: any;
  /** 1 = a lookup may start on this glyph, depending on the next one (see {@link Starts}). */
  startFlag: Uint8Array;
  ligPairs: Set<number>;
  follow: Array<Uint8Array[] | undefined>;
  /** Whether any pair kerning can happen at all. */
  kerns: boolean;
  pairs: PairMap;
  /** The font has GDEF variation deltas: a device-table value is not reproduced. */
  varDeltas: boolean;
  gdefClass: any;
  /** Code point → glyph id (cmap), memoised; −1 = unmapped. */
  gidPages: Array<Int32Array | undefined>;
  adv: AdvanceTable;
  raw: any;
}

const plans = new WeakMap<object, Map<string, Plan | null>>();

function coverageGlyphs(cov: any, out: Uint8Array): boolean {
  if (!cov) return false;
  if (cov.version === 1) {
    const g = cov.glyphs;
    const n = g.length;
    for (let i = 0; i < n; i++) {
      const id = typeof g.get === 'function' ? g.get(i) : g[i];
      if (id < out.length) out[id] = 1;
    }
    return true;
  }
  if (cov.version === 2) {
    const rr = cov.rangeRecords;
    const n = rr.length;
    for (let i = 0; i < n; i++) {
      const r = typeof rr.get === 'function' ? rr.get(i) : rr[i];
      for (let id = r.start; id <= r.end && id < out.length; id++) out[id] = 1;
    }
    return true;
  }
  return false;
}

/** Element `i` of a plain or restructure-lazy array. */
function at(list: any, i: number): any {
  return typeof list.get === 'function' ? list.get(i) : list[i];
}

/**
 * Mark every glyph on which subtable `sub` (of unwrapped `type`) can *start*
 * applying — fontkit checks exactly this coverage against the current glyph
 * before anything else (the mark of a mark attachment, the first input glyph
 * of a context, the first component of a ligature). A glyph outside it is left
 * alone by the subtable, and the run is shortcut only when every glyph is.
 * `false` when the subtable's shape is not recognised (→ no shortcut).
 */
function blockSubtable(isGpos: boolean, type: number, sub: any, out: Uint8Array): boolean {
  if (isGpos) {
    switch (type) {
      case 1: case 3: return coverageGlyphs(sub.coverage, out);
      case 4: case 5: return coverageGlyphs(sub.markCoverage, out);
      case 6: return coverageGlyphs(sub.mark1Coverage, out);
      case 7: case 8: break; // contexts, below
      default: return false;
    }
  } else {
    switch (type) {
      case 1: case 2: case 3: case 4: return coverageGlyphs(sub.coverage, out);
      case 5: case 6: break;
      // 8 (reverse chaining): fontkit 2.0.4 throws on it for every glyph of a run
      // whose features reach the lookup, and falls back to the unkerned sum — no
      // table sum can reproduce that, so no shortcut for the font.
      default: return false;
    }
  }
  // (chained) context: format 1/2 coverage, format 3 first input coverage
  if (sub.version === 1 || sub.version === 2) return coverageGlyphs(sub.coverage, out);
  if (sub.version === 3) {
    const list = sub.coverages ?? sub.inputCoverage;
    return !!list && list.length > 0 && coverageGlyphs(at(list, 0), out);
  }
  return false;
}

/** What a plan records about where lookups can start: whole glyphs, or (glyph, next glyph) pairs. */
interface Starts {
  blocked: Uint8Array;
  /** 1 = some lookup may start on this glyph depending on the next one. */
  startFlag: Uint8Array;
  /** Ligature starts: `first · 65536 + second`. */
  ligPairs: Set<number>;
  /** Per first glyph: sets of next glyphs that may complete a context rule. */
  follow: Array<Uint8Array[] | undefined>;
  /** Follower sets by class definition and class, shared across rules. */
  classSets: Map<object, Map<number, Uint8Array>>;
}

function followSetOfGlyphs(n: number, glyphs: ArrayLike<number> | any, count: number): Uint8Array {
  const set = new Uint8Array(n);
  for (let i = 0; i < count; i++) {
    const g = at(glyphs, i);
    if (g < n) set[g] = 1;
  }
  return set;
}

function followSetOfClass(st: Starts, classDef: any, cls: number): Uint8Array {
  let byClass = st.classSets.get(classDef);
  if (byClass === undefined) st.classSets.set(classDef, (byClass = new Map()));
  let set = byClass.get(cls);
  if (set === undefined) {
    const n = st.blocked.length;
    set = new Uint8Array(n);
    for (let g = 0; g < n; g++) if (classId(g, classDef) === cls) set[g] = 1;
    byClass.set(cls, set);
  }
  return set;
}

function addFollow(st: Starts, g: number, set: Uint8Array): void {
  st.startFlag[g] = 1;
  const list = st.follow[g];
  if (list === undefined) st.follow[g] = [set];
  else if (!list.includes(set)) list.push(set);
}

/**
 * A (chained) context rule fires on glyph g only if the glyph after g matches
 * the rule's second element — input[1], or lookahead[0] for a one-glyph input.
 * Eligible runs hold nothing a lookup flag could skip, so "after" is the
 * adjacent glyph. Rules with no second element block g outright. Backtrack is
 * ignored (only makes this stricter). `false` = unrecognised shape.
 */
function contextStarts(chain: boolean, sub: any, st: Starts): boolean {
  const n = st.blocked.length;
  if (sub.version === 3) {
    const input = chain ? sub.inputCoverage : sub.coverages;
    if (!input || input.length === 0) return false;
    const first = new Uint8Array(n);
    if (!coverageGlyphs(at(input, 0), first)) return false;
    let second: Uint8Array | null = null;
    const secondCov = input.length > 1 ? at(input, 1) : chain && sub.lookaheadCoverage && sub.lookaheadCoverage.length > 0 ? at(sub.lookaheadCoverage, 0) : null;
    if (secondCov) {
      second = new Uint8Array(n);
      if (!coverageGlyphs(secondCov, second)) return false;
    }
    for (let g = 0; g < n; g++) {
      if (first[g] === 0) continue;
      if (second === null) st.blocked[g] = 1;
      else addFollow(st, g, second);
    }
    return true;
  }
  if (sub.version !== 1 && sub.version !== 2) return false;
  const first = new Uint8Array(n);
  if (!coverageGlyphs(sub.coverage, first)) return false;
  for (let g = 0; g < n; g++) {
    if (first[g] === 0) continue;
    let rules: any;
    if (sub.version === 1) {
      rules = (chain ? sub.chainRuleSets : sub.ruleSets)?.[coverageIndex(sub.coverage, g)];
    } else {
      const cls = classId(g, chain ? sub.inputClassDef : sub.classDef);
      rules = (chain ? sub.chainClassSet : sub.classSet)?.[cls];
    }
    if (!rules) {
      // fontkit skips a missing class set of a chained format 2 subtable; every
      // other shape iterates it and throws → leave the glyph to fontkit
      if (!(chain && sub.version === 2)) st.blocked[g] = 1;
      continue;
    }
    for (const rule of rules) {
      const input = chain || sub.version === 1 ? rule.input : rule.classes;
      const look = chain ? rule.lookahead : null;
      if (input && input.length > 0) {
        const v = at(input, 0);
        addFollow(st, g, sub.version === 1 ? followSetOfGlyphs(n, [v], 1) : followSetOfClass(st, chain ? sub.inputClassDef : sub.classDef, v));
      } else if (look && look.length > 0) {
        const v = at(look, 0);
        addFollow(st, g, sub.version === 1 ? followSetOfGlyphs(n, [v], 1) : followSetOfClass(st, sub.lookaheadClassDef, v));
      } else {
        st.blocked[g] = 1;
      }
    }
  }
  return true;
}

/**
 * A ligature substitution starts only on a covered glyph *followed by* its
 * second component (eligible runs hold no marks / ligatures a lookup flag
 * could skip, so "followed by" is plain adjacency). Record those adjacent
 * pairs instead of blocking every covered glyph — `f` alone is fine, `fi` is
 * not. A one-component ligature (a plain substitution) blocks the glyph.
 */
function ligaturePairs(sub: any, st: Starts): boolean {
  const blocked = st.blocked;
  const cov = sub.coverage;
  if (!cov || !sub.ligatureSets) return false;
  const firsts = new Uint8Array(blocked.length);
  if (!coverageGlyphs(cov, firsts)) return false;
  for (let g = 0; g < firsts.length; g++) {
    if (firsts[g] === 0) continue;
    const set = sub.ligatureSets.get(coverageIndex(cov, g));
    if (!set) continue;
    for (const lig of set) {
      const comps = lig.components;
      if (!comps || comps.length === 0) {
        blocked[g] = 1;
      } else {
        st.startFlag[g] = 1;
        st.ligPairs.add(g * 65536 + at(comps, 0));
      }
    }
  }
  return true;
}

/** `[lookupType, subtable]` with GSUB 7 / GPOS 9 extension wrappers removed. */
function unwrap(lookupType: number, sub: any, extType: number): [number, any] {
  return lookupType === extType && sub.extension ? [sub.lookupType, sub.extension] : [lookupType, sub];
}

function lookupFlags(lookup: any): any {
  const f = lookup.flags ?? {};
  return f.flags ?? f;
}

// fontkit's DefaultShaper plan for a left-to-right script (shapers/DefaultShaper.js).
const PLAN_GLOBAL = ['rvrn', 'ltra', 'ltrm', 'ccmp', 'locl', 'rlig', 'mark', 'mkmk', 'calt', 'clig', 'liga', 'rclt', 'curs', 'kern'];
// Its local features (`frac`, `numr`, `dnom`) are assigned only to digits around U+2044,
// which the script table leaves to fontkit: their lookups never apply to a shortcut run.

/** The run-wide feature tags fontkit's default shaper enables, after `setFeatureOverrides(features)`. */
function planTags(features: Record<string, boolean> | undefined): string[] {
  const tags = new Set(PLAN_GLOBAL);
  if (features) {
    for (const tag in features) {
      if (features[tag]) tags.add(tag);
      else tags.delete(tag);
    }
  }
  return [...tags];
}

function buildPlan(raw: any, script: string, features: Record<string, boolean> | undefined): Plan | null {
  if (raw.morx) return null;
  // fontkit's layout engine (a cached getter: building it shapes nothing)
  const engine = raw._layoutEngine?.engine;
  const tags = planTags(features);
  const numGlyphs = raw.numGlyphs;
  const blocked = new Uint8Array(numGlyphs);
  const st: Starts = { blocked, startFlag: new Uint8Array(numGlyphs), ligPairs: new Set(), follow: [], classSets: new Map() };

  const gsub = engine?.GSUBProcessor;
  if (gsub) {
    // fontkit falls back to the previously selected script when neither the script nor a default
    // exists — state this cache cannot see.
    if (!gsub.findScript(script) && !gsub.findScript(['DFLT', 'dflt', 'latn'])) return null;
    gsub.selectScript(script, undefined, undefined);
    for (const { lookup } of gsub.lookupsForFeatures(tags)) {
      for (const s of lookup.subTables) {
        const [type, sub] = unwrap(lookup.lookupType, s, 7);
        const pairwise = !lookupFlags(lookup).ignoreBaseGlyphs;
        const ok = pairwise && type === 4 ? ligaturePairs(sub, st)
          : pairwise && (type === 5 || type === 6) ? contextStarts(type === 6, sub, st)
          : blockSubtable(false, type, sub, blocked);
        if (!ok) return null;
      }
    }
  }

  const pairLookups: any[][] = [];
  let gposKern = false;
  const gpos = engine?.GPOSProcessor;
  if (gpos) {
    if (!gpos.findScript(script) && !gpos.findScript(['DFLT', 'dflt', 'latn'])) return null;
    gpos.selectScript(script, undefined, undefined);
    gposKern = !!gpos.features.kern;
    for (const { lookup } of gpos.lookupsForFeatures(tags)) {
      const subs: any[] = [];
      const types: number[] = [];
      let isPair = true;
      for (const s of lookup.subTables) {
        const [type, sub] = unwrap(lookup.lookupType, s, 9);
        if (type !== 2) isPair = false;
        subs.push(sub);
        types.push(type);
      }
      if (isPair) {
        if (lookupFlags(lookup).ignoreBaseGlyphs) return null;
        pairLookups.push(subs);
      } else {
        for (let k = 0; k < subs.length; k++) {
          // a pair subtable outside the kerning set: block its first glyphs
          const pairwise = !lookupFlags(lookup).ignoreBaseGlyphs;
          const ok = types[k] === 2 ? coverageGlyphs(subs[k].coverage, blocked)
            : pairwise && (types[k] === 7 || types[k] === 8) ? contextStarts(types[k] === 8, subs[k], st)
            : blockSubtable(true, types[k], subs[k], blocked);
          if (!ok) return null;
        }
      }
    }
  }
  // GPOS without `kern` (or no GPOS): fontkit kerns from the `kern` table, unless kerning is off.
  const kernTable = !gposKern && features?.kern !== false && raw.kern ? raw.kern : null;

  const gdef = raw.GDEF;
  return {
    blocked,
    startFlag: st.startFlag,
    ligPairs: st.ligPairs,
    follow: st.follow,
    pairLookups,
    kernTable,
    kerns: pairLookups.length > 0 || kernTable !== null,
    pairs: new Map(),
    varDeltas: !!(raw._variationProcessor && gdef && gdef.itemVariationStore),
    gdefClass: gdef?.glyphClassDef ?? null,
    gidPages: [],
    adv: advanceTableOf(raw),
    raw,
  };
}

function planFor(raw: any, script: string, featKey: string, features: Record<string, boolean> | undefined): Plan | null {
  let byKey = plans.get(raw);
  if (byKey === undefined) {
    byKey = new Map();
    plans.set(raw, byKey);
  }
  const key = script + featKey;
  let plan = byKey.get(key);
  if (plan === undefined) {
    try {
      plan = buildPlan(raw, script, features);
    } catch {
      // A GSUB / GPOS / GDEF table restructure cannot decode (fontkit itself
      // throws on it inside layout() and the measure path falls back there):
      // no shortcut for this font and feature set, and no second attempt.
      plan = null;
    }
    byKey.set(key, plan);
  }
  return plan;
}

// ── Glyph / pair lookups (fontkit semantics) ─────────────────────────────

function classId(glyph: number, classDef: any): number {
  if (classDef.version === 1) {
    const i = glyph - classDef.startGlyph;
    const arr = classDef.classValueArray;
    if (i >= 0 && i < arr.length) return typeof arr.get === 'function' ? arr.get(i) : arr[i];
    return 0;
  }
  if (classDef.version === 2) {
    const rr = classDef.classRangeRecord;
    const n = rr.length;
    for (let k = 0; k < n; k++) {
      const r = typeof rr.get === 'function' ? rr.get(k) : rr[k];
      if (r.start <= glyph && glyph <= r.end) return r.class;
    }
  }
  return 0;
}

function coverageIndex(cov: any, glyph: number): number {
  if (cov.version === 1) {
    const g = cov.glyphs;
    if (typeof g.indexOf === 'function') return g.indexOf(glyph);
    for (let i = 0; i < g.length; i++) if (g.get(i) === glyph) return i;
    return -1;
  }
  if (cov.version === 2) {
    const rr = cov.rangeRecords;
    const n = rr.length;
    for (let k = 0; k < n; k++) {
      const r = typeof rr.get === 'function' ? rr.get(k) : rr[k];
      if (r.start <= glyph && glyph <= r.end) return r.startCoverageIndex + glyph - r.start;
    }
  }
  return -1;
}

/** fontkit `KernProcessor.getKerning` (TrueType / OpenType `kern` table). Throws where it throws. */
function kernTableValue(kern: any, left: number, right: number): number {
  let res = 0;
  for (const table of kern.tables) {
    if (table.coverage.crossStream) continue;
    if (table.version === 0) {
      if (!table.coverage.horizontal) continue;
    } else if (table.version === 1) {
      if (table.coverage.vertical || table.coverage.variation) continue;
    } else {
      throw new Error('Unsupported kerning table version');
    }
    let val = 0;
    const s = table.subtable;
    if (table.format === 0) {
      // fontkit's binarySearch over pairs sorted by (left, right)
      const pairs = s.pairs;
      let lo = 0;
      let hi = pairs.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const p = pairs[mid];
        const c = left - p.left || right - p.right;
        if (c === 0) { val = p.value; break; }
        if (c < 0) hi = mid - 1;
        else lo = mid + 1;
      }
    } else if (table.format === 2) {
      let leftOffset = 0;
      let rightOffset = 0;
      if (left >= s.leftTable.firstGlyph && left < s.leftTable.firstGlyph + s.leftTable.nGlyphs) leftOffset = s.leftTable.offsets[left - s.leftTable.firstGlyph];
      else leftOffset = s.array.off;
      if (right >= s.rightTable.firstGlyph && right < s.rightTable.firstGlyph + s.rightTable.nGlyphs) rightOffset = s.rightTable.offsets[right - s.rightTable.firstGlyph];
      val = s.array.values.get((leftOffset + rightOffset - s.array.off) / 2);
    } else if (table.format === 3) {
      if (left >= s.glyphCount || right >= s.glyphCount) return 0;
      val = s.kernValue[s.kernIndex[s.leftClass[left] * s.rightClassCount + s.rightClass[right]]];
    } else {
      throw new Error('Unsupported kerning sub-table format');
    }
    if (table.coverage.override) res = val;
    else res += val;
  }
  return res;
}

const BIAS = 32768;

/**
 * Kerning of the adjacent pair (a, b) as fontkit applies it: `value1` on `a`,
 * `value2` on `b`, encoded; `NaN` when it cannot be reproduced exactly.
 */
function evalPair(plan: Plan, a: number, b: number): number {
  let v1 = 0;
  let v2 = 0;
  for (const subs of plan.pairLookups) {
    for (const t of subs) {
      const index = coverageIndex(t.coverage, a);
      if (index === -1) continue;
      let pair: any = null;
      if (t.version === 1) {
        const set = t.pairSets.get(index);
        for (const p of set) if (p.secondGlyph === b) { pair = p; break; }
        if (pair === null) continue; // subtable did not apply → next subtable
      } else if (t.version === 2) {
        const c1 = classId(a, t.classDef1);
        const c2 = classId(b, t.classDef2);
        pair = t.classRecords.get(c1).get(c2);
      } else {
        return NaN;
      }
      const p1 = pair.value1;
      const p2 = pair.value2;
      if (plan.varDeltas && ((p1 && p1.xAdvDevice) || (p2 && p2.xAdvDevice))) return NaN;
      if (p1 && p1.xAdvance != null) v1 += p1.xAdvance;
      if (p2 && p2.xAdvance != null) v2 += p2.xAdvance;
      break; // first applicable subtable wins
    }
  }
  if (plan.kernTable) v1 += kernTableValue(plan.kernTable, a, b);
  if (!Number.isInteger(v1) || !Number.isInteger(v2) || v1 < -BIAS || v1 >= BIAS || v2 < -BIAS || v2 >= BIAS) return NaN;
  return (v1 + BIAS) * 65536 + (v2 + BIAS);
}

/** Glyph id for `cp`, or −1 when unmapped / not shortcut-safe in this plan. */
function glyphOf(plan: Plan, cp: number): number {
  const hi = cp >> 8;
  let page = plan.gidPages[hi];
  if (page === undefined) {
    page = new Int32Array(256).fill(-2);
    plan.gidPages[hi] = page;
  }
  let g = page[cp & 0xff];
  if (g === -2) {
    g = -1;
    if (plan.adv.has(cp)) {
      const id = plan.raw.glyphForCodePoint(cp).id;
      const cls = plan.gdefClass ? classId(id, plan.gdefClass) : 0;
      // marks and ligatures may be skipped by lookup flags: leave them to fontkit
      if (id > 0 && id < plan.blocked.length && plan.blocked[id] === 0 && cls !== 2 && cls !== 3) g = id;
    }
    page[cp & 0xff] = g;
  }
  return g;
}

/** Whether some lookup may start on `cur` because `next` follows it. */
function pairStarts(plan: Plan, cur: number, next: number): boolean {
  if (plan.ligPairs.has(cur * 65536 + next)) return true;
  const sets = plan.follow[cur];
  if (sets !== undefined) for (const set of sets) if (set[next] === 1) return true;
  return false;
}

// ── Entry point ─────────────────────────────────────────────────────────

let enabled = true;
/** @internal Turn the shortcut off (differential tests, benches). */
export function setShapeTablesEnabled(on: boolean): void {
  enabled = on;
}

let lastRaw: any = null;
let lastKey = '';
let lastPlan: Plan | null = null;

/**
 * Width in px of `text` shaped with `features`, as `computePx`'s shape branch
 * would compute it from fontkit `layout()` — or `NaN` when this run needs the
 * real shaper. `q` is the advance quantum (0 = none).
 */
export function shapedWidthFast(
  raw: any,
  scale: number,
  q: number,
  text: string,
  featKey: string,
  features: Record<string, boolean> | undefined,
  noKern: boolean,
): number {
  if (!enabled) return NaN;
  const sc = scriptClass ?? (scriptClass = buildScriptClass());
  const n = text.length;
  let script = Sc.Common;
  for (let i = 0; i < n; i++) {
    const k = sc[text.charCodeAt(i)];
    if (k === Sc.None) return NaN;
    if (script === Sc.Common && k !== Sc.Common) script = k;
  }
  const key = SCRIPT_TAGS[script] + featKey;
  let plan: Plan | null;
  if (raw === lastRaw && key === lastKey) {
    plan = lastPlan;
  } else {
    plan = planFor(raw, SCRIPT_TAGS[script], featKey, noKern ? { ...features, kern: false } : features);
    lastRaw = raw;
    lastKey = key;
    lastPlan = plan;
  }
  if (plan === null) return NaN;

  const adv = plan.adv;
  const kerns = plan.kerns;
  const pairs = plan.pairs;
  const startFlag = plan.startFlag;
  let px = 0;
  let v2prev = 0;
  let cur = glyphOf(plan, text.charCodeAt(0));
  if (cur < 0) return NaN;
  for (let i = 0; i < n; i++) {
    const base = adv.advance(text.charCodeAt(i));
    let shaped = base;
    let next = -1;
    if (i + 1 < n) {
      next = glyphOf(plan, text.charCodeAt(i + 1));
      if (next < 0) return NaN;
      if (startFlag[cur] === 1 && pairStarts(plan, cur, next)) return NaN;
    }
    if (kerns) {
      let v1 = 0;
      let v2 = 0;
      if (next >= 0) {
        const pk = cur * 65536 + next;
        let code = pairs.get(pk);
        if (code === undefined) {
          try {
            code = evalPair(plan, cur, next);
          } catch {
            code = NaN; // fontkit would throw too and fall back: let it
          }
          pairs.set(pk, code);
        }
        if (code !== code) return NaN;
        v1 = Math.floor(code / 65536) - BIAS;
        v2 = (code % 65536) - BIAS;
      }
      // fontkit: pos[i] = base, += value2 of (i−1, i), += value1 of (i, i+1)
      if (v2prev !== 0 || v1 !== 0) {
        if (!Number.isInteger(base)) return NaN;
        shaped = base + v2prev + v1;
      }
      v2prev = v2;
    }
    cur = next;
    px += q ? Math.round((base * scale) / q) * q + (shaped - base) * scale : shaped * scale;
  }
  return px;
}

/** @internal The OpenType script tag the shortcut assumes fontkit detects for `cp` ('zzzz' = Common), or `null` when `cp` always takes the fontkit path. */
export function shapeScriptTagOf(cp: number): string | null {
  const sc = scriptClass ?? (scriptClass = buildScriptClass());
  const k = cp <= 0xffff ? sc[cp] : 0;
  return k === 0 ? null : SCRIPT_TAGS[k];
}
