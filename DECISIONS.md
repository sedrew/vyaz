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
