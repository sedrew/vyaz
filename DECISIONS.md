# DECISIONS — fix/office-text-parity

Decisions taken while aligning vyaz output with PowerPoint. Each entry: the
decision, why, and the alternatives that were considered.

## 5. Font family with a quote in its name

**Decision.** `makeFontToken` writes a family name that contains `'`, `"` or
`\` as a CSS string (`"Odd 'Name'"`, with `"` and `\` escaped); every other
name stays bare, byte-for-byte as before. The measure context's family-list
parser now splits on commas outside quotes, unquotes a fully quoted entry and
keeps a bare entry exactly as written (a quote inside a bare name is part of
the name).

**Why.** The old parser stripped a leading and a trailing quote from every
entry, so `Odd 'Name'` became `Odd 'Name` and was not found: `'throw'` raised
`FontNotFoundError`, and the text never produced a span. Bare names keep
their old token because the token is part of the prepared-paragraph cache key.

**Alternatives.** Always quote every family (changes every token and cache key
for no gain); strip quotes from family names on registration (silently changes
the user's family name). The renderer's `safeFamily` still strips quotes from
the emitted `font-family` attribute — that is an injection guard and was left
alone; layout, widths and glyph positions use the exact face.

## 1. Table cells get the text layout options

**Decision.** `TableLayoutOptions` now extends `TableTextLayoutOptions`
(`glyphAdvances`, `shaping`, `kernMinSize`, `advanceQuantum`,
`textBoxPadding`, `markMissingGlyphs`). Every one the caller sets is forwarded
unchanged to each cell's `layoutTextFrame` — main content, the natural-width
pass, `before` / `after` — and to nested tables.

**Why.** Only `mode` / `onMissingFont` were forwarded, so a cell measured with
the mode defaults while the same text in a text frame used the caller's grid,
kerning threshold and padding; `glyphAdvances` never reached cells, so the
`glyph` preset had no per-glyph positions in tables.

**Alternatives.** Accept a whole `LayoutOptions` (would also forward
`autofit`, which has no meaning for a cell measured twice); forward only the
four options named in the report (`shaping` and `markMissingGlyphs` have the
same problem, so they are included).

## 2. Office border model for table cells

**Decision.** New `TableLayoutOptions.cellBorders: 'inset' | 'overlay'`,
default `'inset'` (the existing CSS border-box behaviour). Under `'overlay'`
the content is inset by the padding (cell margins) only: a border neither
moves the text nor adds to the measured column width / row height. The
result gets an additive `TableCellLayoutResult.contentInset` (always set by
`layoutTableFrame`, typed optional so hand-built results still compile) and
`renderTableToSVG` places cell content by it, falling back to padding +
border when it is absent. The option is forwarded to nested tables.

**Why.** PowerPoint draws cell borders on the cell edge and positions text by
`marL/marR/marT/marB` alone. A separate option, not `mode: 'office'`, keeps
the default output of every existing caller (including office-mode callers)
unchanged.

**Alternatives.** Tie it to `mode: 'office'` (changes office-mode tables for
existing users); a per-cell style field (the model is a property of the
target application, not of one cell). Border *painting* is unchanged: the
stroke still sits inside the cell box, while PowerPoint centres it on the
grid line. For hairline borders (¼–1 pt) the difference is below a point;
centring the stroke would change the table's outer size and every table
golden, so it was left for a separate, opt-in change.

## 3. Units of the office constants

**Decision.** New `LayoutOptions.units: 'pt' | 'px'` (default `'pt'`, the old
behaviour), also forwarded by tables. It only scales the `mode: 'office'`
*defaults*: `advanceQuantum` 0.125 → 1/6, `kernMinSize` 12 → 16,
`textBoxPadding` 1 → 4/3 under `'px'` (96 dpi). Explicit option values are
in the caller's unit already and are never converted; browser mode has no
pt constants and ignores it.

**Why.** Layout is unit-agnostic, but these three constants are PowerPoint
values in points; a px caller got a 1/8 px grid, kerning from 9 pt and a
0.75 pt padding.

**Alternatives.** Exported px constants (`OFFICE_*_PX`) the caller passes
explicitly — works, but every caller has to know all three; a numeric
`unitsPerPt` scale (more general, but `'px'` is the only real second unit and
a number invites mistakes). Converting explicit values too was rejected: it
would silently change callers who already pass px values.

## 4. End-of-paragraph style (`a:endParaRPr`)

**Decision.** New optional `Paragraph.endRunStyle`
(`fontFamily` / `fontSize` / `fontWeight` / `fontStyle`). It sizes an empty
paragraph (`children: []`) and, in `mode: 'office'`, the empty line after a
final `\n`. With a `fontFamily` the empty line is laid out as a strut in that
font (real metrics, a zero-width span carrying the style); with `fontSize`
only, the existing fallback line box is built from that size instead of
`DEFAULT_TEXT_STYLE.fontSize`. Lines that contain text ignore it.

**Why.** PowerPoint takes the height of an empty line from the paragraph's
end mark; vyaz used 12 for every empty paragraph, so a blank line in 9 pt or
20 pt text was the wrong height and everything below it moved.

**Alternatives.** A full `Partial<TextRun>` (colour, decoration… have no
effect on an empty line); applying the end style to the last line with text
too (Word does, PowerPoint's behaviour for a non-empty line was not
verified, and it would change existing layouts); a frame-level default
(less precise than per paragraph, which is what DrawingML stores).
`@vyaz/converters` does not set it yet.

## 6. Breaking a word wider than the box

**Decision.** New `LayoutOptions.overflowWrap` (`'normal' | 'break-word' |
'anywhere'`), the default for every paragraph that leaves
`style.overflowWrap` unset; a paragraph's own value wins. Unset keeps the
old behaviour (`'normal'`, the word overflows) in every mode, office
included. Tables forward it to cell text.

**PowerPoint check.** A probe deck (Arial 12–18 pt, insets 0, boxes 5–100 pt;
lone long words, a long word after a short one, after a hyphen, before
punctuation, digits, a box narrower than one glyph) was laid out by
PowerPoint for Mac 16.x and its lines read through the object model.
PowerPoint uses the ordinary break opportunities first (space, hyphen) and
then breaks the word at the last grapheme that still fits — exactly CSS
`overflow-wrap: break-word`. vyaz with `mode: 'office'` +
`overflowWrap: 'break-word'` reproduced all 8 cases line for line; they are
frozen in `tests/overflow-wrap-option.test.ts`.

**Why opt-in even in office mode.** The task asks for the old default, and
`'break-word'` also splits words under an intrinsic-width probe
(`width: 1e-3`), which existing office callers use for min-content sizing
(see `tests/overflow-wrap.test.ts`).

**Alternatives.** A new `'office'` value that maps to `'break-word'` only in
office mode (no behavioural difference was found that would justify a
fourth value); making `'break-word'` the office default (breaks intrinsic
probes and the "default unchanged" rule).

## 7. `TableCell.before` overlapping the cell content

**Update — implemented as proposed** (owner's decision):
`TableCellStyle.slots: 'overlay' | 'reserve'` (default `'overlay'`) and
`slotGap` (default 0), cascading from `defaultCellStyle`. Under `'reserve'`
the slots are laid out first and their width + gap goes into the content
inset and the natural-width pass; the slots stay at the padding edge,
vertically centred as before. `before` / `after` are now laid out once,
up front, in both modes (they never depended on the column width).

**Original decision.** No code change. `before` keeps being painted at
`cell.x + contentInset.left` (the content's own x), vertically centred, and
`after` right-anchored, without contributing to column width — as
documented on `TableCell.before`.

**Proposal (opt-in, default unchanged).** A per-cell style field
`TableCellStyle.slots?: 'overlay' | 'reserve'` (cascading from
`defaultCellStyle`, default `'overlay'` = today):

- `'reserve'` lays `before` / `after` out first and adds their natural width
  plus an optional `slotGap` (default 0) to the left / right content inset,
  so the content starts after the marker. The reserved width also counts in
  the natural-width pass, so auto-sized columns grow to fit marker + text.
- `contentInset` (added for item 2) already carries the final inset, so
  `renderTableToSVG` would need no change beyond what it does now.

This is what both targets do: CSS `::before` as an inline box (or a list
marker with `list-style-position: inside`) pushes the text; in PowerPoint
the equivalent is a bullet with a hanging indent (`marL` + `indent`) or a
larger cell margin — the marker never sits on top of the text. Vertical
centring would stay as is (PowerPoint bullets sit on the first baseline, so
a `'baseline'` vertical mode could be a later addition).

**Alternatives.** A table-wide option (less flexible: icon columns and
plain columns are usually mixed in one table); changing the default
(breaks documented behaviour and every table golden that uses `before`).
