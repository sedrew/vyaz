# wasm-kernels (experiment — not wired into layout)

Hand-written Rust → `wasm32-unknown-unknown` kernels, `no_std`, no allocator,
no wasm-bindgen: fixed buffers in linear memory and raw `extern "C"` exports.
The module is **1,581 bytes** (vs ~1.4 MB for a parley build), inlined as base64
in `kernels.wasm.ts` and instantiated synchronously
(`new WebAssembly.Module(bytes)`), so it works the same in Bun, Node and
browsers (well under Chrome's main-thread sync-compile limit).

```bash
sh experiments/wasm-kernels/build.sh   # cargo + wasm32-unknown-unknown; reproducible (same sha1 on rebuild)
bun run bench/kernels.ts               # JS vs WASM, every result checked equal
```

Kernels, each with a line-for-line JS mirror in `kernels.ts`:

- `break_lines` / `break_lines_batch` — greedy breaking over segment widths
  (`Float64Array`) + kinds (`Uint8Array`: word / collapsible space / hard break).
- `measure_utf16` — UTF-16 → Σ advance on the 1/8 grid + class-pair kerning
  from dense precompiled tables.

## Result (Apple M-series, Bun 1.4.2 / JSC, and Node 22 / V8; min of 9)

| kernel | input | JSC js | JSC wasm | V8 js | V8 wasm |
|---|---|---:|---:|---:|---:|
| break_lines (resident) | 30 segments | 37 ns | 37 ns | 76 ns | 44 ns |
| break_lines (resident) | 1,000 segments | 1.34 µs | 1.67 µs | 2.72 µs | 1.70 µs |
| break_lines + copy-in | 30 segments | 37 ns | 63 ns | 76 ns | 66 ns |
| batch, 900 paras × 30 segs | one width | 42 µs | 55 µs | 59 µs | 44 µs |
| measure (copy string in + call) | 30 chars | 88 ns | 100 ns | 204 ns | 125 ns |
| measure (copy string in + call) | 80 chars | 203 ns | 230 ns | 798 ns | 290 ns |
| bare JS→WASM call | — | 9 ns (empty JS fn 5 ns) | | 7 ns (4 ns) | |

- **JSC (Bun):** JIT-ed JS ties or beats WASM at every size; copying inputs
  into linear memory makes WASM 1.3–2.5× slower for paragraph-sized inputs.
- **V8 (Node):** WASM wins 1.4–2.7× on the raw loops.
- **Either way it does not matter for layout:** breaking a 30-segment
  paragraph costs ~40–80 ns, while one `layoutTextFrame()` call of a small
  frame costs ~15 µs. In the consumer-shaped profile, pretext's line stepping
  (`stepPreparedSimpleLineGeometry`) is ~0.6% and the per-string measure
  shortcut ~0.4%; the rest is object construction in `positionLines`,
  pretext line materialisation, source indices, key building. A WASM kernel
  cannot remove those — they exist to build the JS result objects.

So the low-level win that shipped is the *precompiled tables* part
(`src/measure/FontTables.ts`, `src/measure/ShapeTables.ts`), in plain JS.
WASM becomes worth revisiting only if the whole per-paragraph pipeline
(segments → breaks → positioned spans) moved into linear memory with a
flat, typed-array result instead of `Line`/`Span` objects.
