# Changelog

## 0.5.0

- Calculation blocks use the variables defined above them in the note, and the text below a block can use the variables defined in the block. Changing a variable above a block updates its results, in the note and in the rendered block.
- A variable redefined in a block takes its new value from that line on, without changing the line above.
- A line with a formula and a result, such as `U = R * I = 3.3 V` after pressing Tab, now defines `U` from the formula. Changing `R` updates everything that uses `U`; before, `U` stayed at the inserted `3.3 V`.
- Warning when a variable hides a unit after a number: with `A = 3`, `2 A` is 6, not 2 amperes. The result shows "⚠ A: your variable, not the unit", in blocks and next to the grey result.

## 0.4.1

- In a calculation block, Backspace and Delete now work inside a result: a result you erase is no longer written back straight away. It comes back at your next edit in the block if the line still ends with `=`.
- `Ohm`, `kOhm`, `MOhm` and `Ohms` are accepted as well as `ohm` and `Ω`, in blocks and in normal text.
- In a calculation block, a variable that can't be defined (`R = 15 Ohmz`) shows `?` with the reason on its own line, instead of only an "unknown" error further down.
- Variable names with a word after `_` are shown with a subscript: `U_max` is displayed as U with "max" below.

## 0.4.0

- New `calcul` code block (alias `calc`): end a line with `=` and the result is written after it, then kept up to date when you change a variable in the block. Ctrl+Z undoes an edit and its results together.
- Calculation blocks are displayed with LaTeX formatting (units, powers of ten), in reading view and PDF exports too.
- New setting to only display results in calculation blocks instead of writing them.
- In a calculation block, a line whose calculation fails is never rewritten: text after `=` (`price = high`, a URL…) is kept. An outdated result is shown struck through next to the error.

## 0.3.3

- Calculations in lists now work: a leading bullet is no longer read as a minus sign (`- 48000 * 2 =` gives `96000`, not `-96000`). Numbered lists, task checkboxes, blockquotes and headings are handled the same way.
- Variables and functions can be defined in numbered lists, task items, blockquotes and headings.
- `-5` without a space is still a negative number.

## 0.3.2

- Release files now come with GitHub artifact attestations, so their provenance can be verified.
- Release notes are filled in automatically.

## 0.3.1

- Interface in English, and in French when Obsidian is set to French.
- New `graph` code block (the `graphe` alias still works).
- Compatibility fix for iOS versions older than 16.4.
- Settings appear in the settings search (Obsidian 1.13 and later).
- Plugin renamed to Inline Calcul.

## 0.3.0

- First public version: inline calculations with Tab to insert, units, variables, custom functions, LaTeX, reading view and function graphs.
