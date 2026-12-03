# Inline Calcul

An [Obsidian](https://obsidian.md) plugin: type a calculation ending with `=` and the result appears in grey right after it. Press **Tab** (or click) to insert it into the note.

```
The power is 5 * 8 / 4 =                 → 10
5 V / 2 kohm =                           → 2.5 mA
100 km/h to m/s =                        → 27.77777778 m / s
$\frac{10}{4} \cdot 3 =$                 → 7.5
```

The interface is in English, and in French when Obsidian is set to French.

## Features

- **Arithmetic**: `+ - * / ^ !`, parentheses, `mod`, and symbols such as `× ÷ · − ² ³ √ π`.
- **Functions**: `sqrt`, `ln`, `log10`, `sin`/`cos`/`tan`…, `round`, `min`/`max`, `mean`, `combinations`, `gcd`… and the constants `pi`, `e`, `i`.
- **Units** (powered by [mathjs](https://mathjs.org)) with prefixes and `to` conversion: `1/(2*pi*1 kohm*100 nF) =` → `1.591549431 kHz`.
- **Variables**: a line `R = 1 kohm` defines `R` for the lines below it. On a line such as `U = R * I = 3.3 V`, `U` follows the formula, not the written result.
- **Variables named like a unit** (`A`, `V`, `m`, `s`, `C`…) replace that unit below them: with `A = 3`, `2 A` is 6. The result then shows a ⚠ warning.
- **Ohms**: `ohm`, `Ohm`, `kOhm` and `Ω` all work.
- **Custom functions**: `P(U, R) = U^2 / R`, then `P(5 V, 1 kohm) =` → `25 mW`.
- **LaTeX**: `$…=$` with `\frac`, `\sqrt`, `\cdot`, `\times`, `\pi`, `\sin`…
- **Reading view and PDF export**: results are shown there too (except for LaTeX calculations).
- Other code blocks, `inline code`, frontmatter, `==highlights==`, `<=` and `>=` are ignored.

A calculation must start with a digit, a parenthesis, a function, a constant or a variable you defined. This keeps ordinary words from being read as units.

## Calculation blocks

For a formula you keep tweaking, use a `calcul` code block (the `calc` alias works too). End a line with `=` and the result is written right after it, then kept up to date as you edit the block:

````
```calcul
R = 220 ohm
I = 15 mA
U = R * I = 3.3 V
P = U * I = 49.5 mW
```
````

Change `I` to `20 mA` and the note becomes `U = R * I = 4.4 V` and `P = U * I = 88 mW`. The block is displayed with LaTeX formatting, in reading view and PDF exports too.

- A line `name = expression` defines a variable, `f(x) = …` a function.
- A block uses the variables defined above it in the note, and the text below a block can use the variables defined in it. A variable redefined in a block takes the new value from that line on; the line above is not changed. Changing a variable above a block updates the block's results.
- Names are shown with a subscript after `_` or a final number: `R_1` and `R1` as R₁, `U_max` as U with "max" below.
- In a calculation, the text after the last `=` is replaced by the result whenever it changes. If you erase a result yourself, it comes back at your next edit in the block.
- A line that can't be computed, or a variable that can't be defined, shows `?` with the reason (incompatible units, unknown name…) and is never rewritten: text such as `price = high` stays as you wrote it. An outdated result is shown struck through until the line computes again.
- Results are only rewritten when you edit the note in Obsidian, in the block or above it. If the note is changed elsewhere (another editor, sync), the written results update at your next edit there; the displayed block is always recalculated.
- Ctrl+Z undoes an edit and its results in one step.
- Turn off **Write results in calculation blocks** to only display the results.

## Graphs

A graph is drawn automatically below each `f(x) = …` definition (x from -10 to 10). Use the command **Toggle graphs under functions** to show or hide them.

For several curves or another range, use a `graph` code block:

````
```graph
u(t) = 5 V * sin(2*pi*f0*t)
i(t) = u(t) / R
x: 0..40 ms
```
````

- One function per line: a definition, the name of a function defined above, or an expression in `x`.
- Options: `x: a..b [unit]`, `y: a..b`, `height: 300`.
- Hover the graph for a crosshair with values. Curves with different units get one graph per unit.

## Settings

Significant digits · results in reading view · graph under functions · decimal comma (`2,5`) · write results in calculation blocks.

## Installation

- **BRAT**: install [BRAT](https://github.com/TfTHacker/obsidian42-brat), then "Add beta plugin" → `theshiningroastpanda/calcul-inline`.
- **Manual**: download `main.js`, `manifest.json` and `styles.css` from the [latest release](../../releases/latest) into `<vault>/.obsidian/plugins/calcul-inline/`, then enable the plugin.

## Development

```bash
npm install
npm run lint       # Obsidian's ESLint rules
npm test           # calculation engine tests
npm run test:e2e   # browser tests (needs Playwright's Chromium)
npm run build      # produces main.js
```

To publish a version: update `version` in `manifest.json` and `package.json`, add the line to `versions.json` and a section to `CHANGELOG.md`, then create a GitHub release whose tag is that version number. The workflow builds the plugin, attests the files, attaches them and fills in the release notes.

## License

MIT
