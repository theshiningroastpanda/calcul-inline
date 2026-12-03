// Tests navigateur (Chromium via Playwright) : éditeur, mode lecture, graphes.
//   npm run test:e2e
import { build } from "esbuild";
import { chromium } from "playwright";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const out = "test/.tmp";
mkdirSync(out, { recursive: true });
await build({ entryPoints: ["test/page.ts"], bundle: true, outfile: `${out}/page.js`, logLevel: "error" });
const css = readFileSync("styles.css", "utf8");
writeFileSync(`${out}/index.html`, `<html><head><meta charset="utf-8"><style>${css}
.col{width:700px;padding:16px;--font-ui-smaller:12px;--radius-s:4px;--shadow-s:0 2px 6px rgba(0,0,0,.15)}
.theme-light{background:#fff;--background-primary:#fff;--background-modifier-border:#e3e3e3;--text-normal:#222;--text-muted:#5c5c5c;--text-faint:#999;--text-error:#e93147}
.theme-dark{background:#1e1e1e;--background-primary:#1e1e1e;--background-modifier-border:#363636;--text-normal:#dadada;--text-muted:#b3b3b3;--text-faint:#666;--text-error:#fb464c}
</style></head><body><script src="page.js"></script></body></html>`);

let failed = 0;
const check = (name, got, want) => {
	const ok = JSON.stringify(got) === JSON.stringify(want);
	if (!ok) failed++;
	console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `\n     obtenu  ${JSON.stringify(got)}\n     attendu ${JSON.stringify(want)}`);
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const open = async () => {
	const p = await browser.newPage({ viewport: { width: 760, height: 900 } });
	p.on("pageerror", (e) => { failed++; console.log("FAIL erreur page :", e.message); });
	await p.goto(`file://${process.cwd()}/${out}/index.html`);
	return p;
};

// --- Éditeur : résultat fantôme, Tab, variables, LaTeX, fonctions -------------
{
	const p = await open();
	await p.evaluate(() => { window.ed = api.editor("R = 1 kohm\nC = 100 nF\ng(x) = 2*x\n"); });
	await p.click(".cm-content");
	await p.keyboard.press("Control+End");
	await p.keyboard.type("Le résultat vaut 5 * 8 / 4 =");
	check("fantôme affiché", await p.locator(".calcul-inline-ghost").allTextContents(), [" 10"]);
	await p.keyboard.press("Tab");
	await p.keyboard.press("Enter");
	await p.keyboard.type("f = 1/(2*pi*R*C) = ");
	await p.keyboard.press("Tab");
	await p.keyboard.press("Enter");
	await p.keyboard.type("$\\frac{10}{4} =$");
	await p.keyboard.press("ArrowLeft");
	await p.keyboard.press("Tab");
	await p.keyboard.press("End");
	await p.keyboard.press("Enter");
	await p.keyboard.type("g(21) =");
	await p.keyboard.press("Tab");
	await p.keyboard.press("Enter");
	await p.keyboard.type("pas de calcul ici");
	await p.keyboard.press("Tab"); // doit indenter normalement
	check("document après Tab", (await p.evaluate(() => ed.doc())).split("\n").slice(3), [
		"Le résultat vaut 5 * 8 / 4 = 10",
		"f = 1/(2*pi*R*C) = 1.591549431 kHz",
		"$\\frac{10}{4} = 2.5$",
		"g(21) = 42",
		"  pas de calcul ici",
	]);
	check("graphe sous g(x), aucun autre", await p.locator(".calcul-graph").count(), 1);
	await p.evaluate(() => ed.insertTop("h(t) = 2*t\n"));
	check("graphe ajouté pour h(t)", await p.locator(".calcul-graph").count(), 2);
	await p.evaluate(() => ed.toggleGraphs());
	check("graphes masqués", await p.locator(".calcul-graph").count(), 0);
	await p.evaluate(() => ed.toggleGraphs());
	check("graphes réaffichés", await p.locator(".calcul-graph").count(), 2);
	check("infobulle en anglais", await p.evaluate(() => { api.editor("1+1 ="); return document.querySelector(".calcul-inline-ghost").getAttribute("aria-label"); }), "Tab or click to insert");
	await p.close();
}

// --- Bloc ```calcul : résultats écrits et tenus à jour --------------------------
{
	const p = await open();
	await p.evaluate(() => { window.ed = api.editor("Avant\n```calcul\nR = 220 ohm\nI = 15 mA\n```\nx = 1 =\n"); });
	const lines = async () => (await p.evaluate(() => ed.doc())).split("\n");
	await p.click(".cm-content");
	await p.keyboard.press("Control+Home");
	for (let i = 0; i < 3; i++) await p.keyboard.press("ArrowDown");
	await p.keyboard.press("End");
	await p.keyboard.press("Enter");
	await p.keyboard.type("U = R * I =");
	check("bloc : résultat écrit en tapant « = »", (await lines())[4], "U = R * I = 3.3 V");
	check("bloc : curseur après le résultat", await p.evaluate(() => ed.cursor()), (await p.evaluate(() => ed.doc())).indexOf("3.3 V") + 5);
	await p.keyboard.press("Enter");
	await p.keyboard.type("P = U * I =");
	await p.keyboard.press("Enter");
	await p.keyboard.type("U / zz =");
	check("bloc : calculs à la suite", (await lines()).slice(2, 7), ["R = 220 ohm", "I = 15 mA", "U = R * I = 3.3 V", "P = U * I = 49.5 mW", "U / zz ="]);
	// Changer I met à jour U et P
	await p.keyboard.press("ArrowUp");
	await p.keyboard.press("ArrowUp");
	await p.keyboard.press("ArrowUp");
	await p.keyboard.press("End");
	await p.keyboard.press("ArrowLeft");
	await p.keyboard.press("ArrowLeft");
	await p.keyboard.press("ArrowLeft");
	await p.keyboard.press("Backspace");
	await p.keyboard.press("Backspace");
	await p.keyboard.type("20");
	check("bloc : variable modifiée → résultats à jour", (await lines()).slice(3, 6), ["I = 20 mA", "U = R * I = 4.4 V", "P = U * I = 88 mW"]);
	await p.keyboard.press("Control+z");
	check("bloc : un Ctrl+Z annule la modification et ses résultats", (await lines()).slice(3, 6), ["I = 15 mA", "U = R * I = 3.3 V", "P = U * I = 49.5 mW"]);
	check("bloc : hors bloc, rien n'est écrit", (await lines())[8], "x = 1 =");
	// Modification externe : rien n'est réécrit
	await p.evaluate(() => ed.replaceAll("```calcul\na = 2\na * 3 = 5\n```"));
	check("bloc : modification externe non réécrite", (await lines())[2], "a * 3 = 5");
	// Réglage désactivé
	await p.evaluate(() => { ed.setWriteBlockResults(false); ed.replaceAll("```calc\na = 2\n\n```"); });
	await p.click(".cm-line >> nth=2");
	await p.keyboard.type("a * 4 =");
	check("bloc : réglage désactivé", (await lines())[2], "a * 4 =");
	await p.evaluate(() => ed.setWriteBlockResults(true));
	await p.close();
}

// --- Bloc ```calcul : variables de la note -------------------------------------
{
	const p = await open();
	// « 99 V » : résultat périmé, écrit hors d'Obsidian
	await p.evaluate(() => { window.ed = api.editor("R = 220 ohm\n\n```calcul\nI = 15 mA\nU = R * I = 99 V\nR = 1 kohm\nU2 = R * I = 15 V\n```\n\nP = R * I =\nfin"); });
	const lines = async () => (await p.evaluate(() => ed.doc())).split("\n");
	check("note : texte sous le bloc, variables du bloc", await p.locator(".calcul-inline-ghost").allTextContents(), [" 15 V"]);
	// Modifier sous le bloc ne touche pas le bloc
	await p.click(".cm-line >> nth=10");
	await p.keyboard.press("End");
	await p.keyboard.type(" ok");
	check("note : modification sous le bloc → bloc inchangé", (await lines())[4], "U = R * I = 99 V");
	// Modifier R au-dessus met à jour U, pas U2 (R redéfini dans le bloc)
	await p.click(".cm-line >> nth=0");
	await p.keyboard.press("End");
	for (let i = 0; i < 4; i++) await p.keyboard.press("ArrowLeft");
	for (let i = 0; i < 3; i++) await p.keyboard.press("Backspace"); // efface « 220 »
	await p.keyboard.type("330");
	check("note : variable modifiée au-dessus → bloc à jour", [(await lines())[0], (await lines())[4], (await lines())[6]],
		["R = 330 ohm", "U = R * I = 4.95 V", "U2 = R * I = 15 V"]);
	await p.keyboard.press("Control+z");
	check("note : Ctrl+Z annule la modification et le bloc", [(await lines())[0], (await lines())[4]], ["R = 220 ohm", "U = R * I = 99 V"]); // état d'avant, résultat périmé compris
	// Une variable ajoutée au-dessus est vue par le bloc
	await p.evaluate(() => ed.replaceAll("\n```calc\nk * 2 =\n```"));
	await p.click(".cm-line >> nth=0");
	await p.keyboard.type("k = 4");
	check("note : variable ajoutée au-dessus", (await lines())[2], "k * 2 = 8");
	await p.close();
}

// --- Résultat inséré dans le texte, unité cachée par une variable ---------------
{
	const p = await open();
	await p.evaluate(() => { window.ed = api.editor("R = 330 ohm\nI = 15 mA\nU = R * I = 3.3 V\nU * 2 ="); });
	check("texte : la variable suit la formule, pas le résultat inséré", await p.locator(".calcul-inline-ghost").allTextContents(), [" 9.9 V"]);
	await p.close();
}
{
	const p = await open();
	await p.evaluate(() => { window.ed = api.editor("A = 3\n2 A * 2 =\nB = 2\n2 * B ="); });
	check("texte : avertissement à côté du résultat gris", await p.locator(".calcul-warning").allTextContents(), [" ⚠ A: your variable, not the unit"]);
	await p.click(".cm-line >> nth=1");
	await p.keyboard.press("End");
	await p.keyboard.press("Tab");
	check("texte : Tab n'insère pas l'avertissement", (await p.evaluate(() => ed.doc())).split("\n")[1], "2 A * 2 = 12");
	const rows = await p.evaluate(() => api.block("A = 3\nI = 2 A\nI * 2 =\nC = 100 nF\n2 * C ="));
	check("bloc : avertissement seulement sur « 2 A »", rows.map((r) => r.includes("⚠")), [false, true, false, false, false]);
	check("bloc : texte de l'avertissement", rows[1].slice(rows[1].indexOf("⚠")), "⚠ A: your variable, not the unit");
	await p.close();
}

// --- Bloc ```calcul : effacer un résultat ---------------------------------------
{
	const p = await open();
	await p.evaluate(() => { window.ed = api.editor("```calc\nR_1 = 15 ohm\nR_2 = 20 ohm\nR = R_1 + R_2 = 35 ohm\n```"); });
	const line = async (n) => (await p.evaluate(() => ed.doc())).split("\n")[n];
	await p.click(".cm-line >> nth=3");
	await p.keyboard.press("End");
	await p.keyboard.press("Backspace");
	check("bloc : Retour arrière dans un résultat", await line(3), "R = R_1 + R_2 = 35 oh");
	for (let i = 0; i < 6; i++) await p.keyboard.press("Backspace");
	check("bloc : résultat effacé entièrement", await line(3), "R = R_1 + R_2 =");
	// Modifier une autre ligne du bloc récrit le résultat
	await p.click(".cm-line >> nth=1");
	await p.keyboard.press("End");
	for (let i = 0; i < 4; i++) await p.keyboard.press("ArrowLeft");
	await p.keyboard.press("Backspace");
	await p.keyboard.type("6");
	check("bloc : résultat récrit après une autre modification", [await line(1), await line(3)], ["R_1 = 16 ohm", "R = R_1 + R_2 = 36 ohm"]);
	// Sélection du résultat puis Suppr
	await p.click(".cm-line >> nth=3");
	await p.keyboard.press("End");
	for (let i = 0; i < 6; i++) await p.keyboard.press("Shift+ArrowLeft");
	await p.keyboard.press("Delete");
	check("bloc : résultat sélectionné puis supprimé", (await line(3)).trimEnd(), "R = R_1 + R_2 =");
	await p.keyboard.press("Control+z");
	check("bloc : Ctrl+Z rend le résultat", await line(3), "R = R_1 + R_2 = 36 ohm");
	// Effacer dans l'expression récrit toujours le résultat
	await p.keyboard.press("End");
	for (let i = 0; i < 9; i++) await p.keyboard.press("ArrowLeft"); // juste après « R_2 »
	for (let i = 0; i < 6; i++) await p.keyboard.press("Backspace"); // efface « + R_2 » et un espace
	check("bloc : effacer dans l'expression met le résultat à jour", await line(3), "R = R_1 = 16 ohm");
	await p.close();
}

// --- Bloc ```calcul : rendu --------------------------------------------------
{
	const p = await open();
	check("bloc : rendu", await p.evaluate(() => api.block("Circuit\nR = 220 ohm\nI = 15 mA\nU = R * I = 1 V\n\nf(x) = x^2\nf(3) =\nU / zz =\nTension : 2 * U =\nx = 27\nz = 46 mA\nx² * 3x + z =\nx² * 3x + z = 46 mA\nNote : prix = cher")), [
		"Circuit",
		"[R = 220~\\Omega]",
		"[I = 15~\\mathrm{mA}]",
		"[U = R\\cdot I =] [3.3\\,\\mathrm{V}]",
		"",
		"[f\\left(x\\right) = {x}^{2}]",
		"[f\\left(3\\right) =] [9]",
		"[\\frac{U}{\\mathit{zz}} =] ? (unknown: zz)",
		"Tension : [2\\cdot U =] [6.6\\,\\mathrm{V}]",
		"[x = 27]",
		"[z = 46~\\mathrm{mA}]",
		"[{x}^{2}\\cdot3~ x+ z =] ? (incompatible units)",
		"[{x}^{2}\\cdot3~ x+ z =] 46 mA ? (incompatible units)",
		"Note : prix = cher",
	]);
	check("bloc : Ohm, indices et définition en erreur", await p.evaluate(() => api.block("U_max = 5 V\nR_1 = 15 Ohm\nR_2 = 20 kOhm\nR = R_1 + R_2 =\nI = U_max / R =\nx = 15 Ohmz")), [
		"[U_{\\mathrm{max}} = 5~\\mathrm{V}]",
		"[R_{1} = 15~\\Omega]",
		"[R_{2} = 20~\\mathrm{k}\\Omega]",
		"[R = R_{1}+ R_{2} =] [20.015\\,\\mathrm{k}\\Omega]",
		"[I = \\frac{U_{\\mathrm{max}}}{R} =] [0.2498126405\\,\\mathrm{mA}]",
		"[x = 15~\\mathit{Ohmz}] ? (unknown: Ohmz)",
	]);
	check("bloc : chaque ligne rendue connaît sa ligne source", await p.evaluate(() =>
		[...document.querySelectorAll(".calcul-block")].pop().querySelectorAll(":scope > div")[3].getAttribute("data-line")), "3");
	check("bloc : rendu avec les variables de la note", await p.evaluate(() =>
		api.block("U = R * I =\nR = 1 kohm\nR * I =", "R = 220 ohm\nI = 15 mA\n```calcul\nU = R * I =\nR = 1 kohm\nR * I =\n```", 2)), [
		"[U = R\\cdot I =] [3.3\\,\\mathrm{V}]",
		"[R = 1~\\mathrm{k}\\Omega]",
		"[R\\cdot I =] [15\\,\\mathrm{V}]",
	]);
	await p.close();
}

// --- Mode lecture ------------------------------------------------------------
{
	const p = await open();
	const md = "R = 1 kohm\nf(x) = x^2\n\nLe courant vaut 5 V / R =\nf(4) =\n\nPas **gras** = rien\n\n`5*8 =`\n\n- liste 2^8 =";
	const texts = await p.evaluate((md) => api.reading(md, [
		{ html: "<p>R = 1 kohm<br>f(x) = x^2</p>", lineStart: 0, lineEnd: 1 },
		{ html: "<p>Le courant vaut 5 V / R =<br>f(4) =</p>", lineStart: 3, lineEnd: 4 },
		{ html: "<p>Pas <strong>gras</strong> = rien</p>", lineStart: 6, lineEnd: 6 },
		{ html: "<p><code>5*8 =</code></p>", lineStart: 8, lineEnd: 8 },
		{ html: "<ul><li>liste 2^8 =</li></ul>", lineStart: 10, lineEnd: 10 },
	]), md);
	check("lecture : résultats", [texts[1].trim(), texts[2].trim(), texts[3].trim(), texts[4].trim()],
		["Le courant vaut 5 V / R = 5 mA\nf(4) = 16", "Pas gras = rien", "5*8 =", "liste 2^8 = 256"]);
	check("lecture : graphe sous f(x)", await p.locator(".calcul-graph svg").count(), 1);
	await p.close();
}

// --- Graphes : unités, asymptotes, erreurs, survol, langue ---------------------
{
	const p = await open();
	await p.setViewportSize({ width: 1500, height: 1400 });
	await p.evaluate(() => {
		document.body.style.cssText = "display:flex;margin:0;font-family:sans-serif";
		for (const theme of ["theme-light", "theme-dark"]) {
			const defs = ["f0 = 50 Hz", "R = 1 kohm"];
			const col = api.graph(defs, "sin(x)\ncos(x)\ng(x) = x/5\nx: -2*pi..2*pi", theme);
			for (const b of ["u(t) = 5 V * sin(2*pi*f0*t)\ni(t) = u(t) / R\nx: 0..40 ms", "tan(x)\n1/x\nx: -5..5\ny: -6..6", "truc bizarre\nx: a..b"]) {
				col.append(...api.graph(defs, b, theme).childNodes);
			}
		}
	});
	const light = p.locator(".theme-light");
	check("3 courbes + légende", [await light.locator(".calcul-graph").nth(0).locator("path.cg-line").count(), await light.locator(".calcul-graph").nth(0).locator(".calcul-graph-legend-item").count()], [3, 3]);
	check("unités différentes → 2 graphes", await light.locator(".calcul-graph").nth(1).locator("svg").count(), 2);
	check("unités des axes", await light.locator(".calcul-graph").nth(1).locator("text.cg-unit").allTextContents(), ["ms", "V", "ms", "mA"]);
	check("erreurs en anglais", await light.locator(".calcul-graph-error").innerText(), "Not understood: “truc bizarre” · Unreadable range: “x: a..b” (e.g. x: -5..5 or x: 0..20 ms)");
	const bb = await light.locator(".calcul-graph").nth(1).locator("svg").nth(1).boundingBox();
	await p.mouse.move(bb.x + bb.width * 0.3, bb.y + bb.height / 2);
	await p.mouse.move(bb.x + bb.width * 0.31, bb.y + bb.height / 2);
	const tip = light.locator(".calcul-graph").nth(1).locator(".calcul-graph-tip").nth(1);
	check("infobulle visible au survol", [await tip.isVisible(), /^x = [\d.]+ ms\ni\(t\) : -?[\d.]+ mA$/.test(await tip.innerText())], [true, true]);
	await p.screenshot({ path: `${out}/graphs.png`, fullPage: true });
	check("erreur en français", await p.evaluate(() => { api.setLocale("fr"); return api.graph([], "", "theme-light").innerText; }), "Aucune fonction à tracer.");
	await p.close();
}

await browser.close();
console.log(failed ? `\n${failed} échec(s)` : "\nTout passe.");
process.exit(failed ? 1 : 0);
