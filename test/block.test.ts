// Bloc ```calcul : analyse, résultats écrits dans la note, rendu LaTeX.
import { DEFAULT_SETTINGS as S } from "../src/core";
import { blockEdits, cursorColumn, evaluateBlock, findCalcBlocks } from "../src/block";
import { exprToTex, valueToTex } from "../src/tex";
import { rawEvaluate } from "../src/core";

export function runBlockTests(): number {
	let fail = 0;
	const check = (name: string, got: unknown, want: unknown) => {
		const ok = JSON.stringify(got) === JSON.stringify(want);
		if (!ok) fail++;
		console.log(ok ? "ok  " : "FAIL", "bloc :", name, ok ? "" : `\n     obtenu  ${JSON.stringify(got)}\n     attendu ${JSON.stringify(want)}`);
	};
	const results = (lines: string[]) => evaluateBlock(lines, S).map((l) => l.slot ? (l.result ?? "?") : l.kind);

	// --- Analyse -----------------------------------------------------------------
	check("définitions et calculs", results([
		"R = 220 ohm",
		"I = 15 mA",
		"U = R * I =",
		"P = U * I = 1 W",
		"",
		"Tension totale",
		"2 * U =",
	]), ["assign", "assign", "3.3 V", "49.5 mW", "blank", "text", "6.6 V"]);

	check("un calcul déjà rempli est recalculé", results(["a = 2", "a * 3 = 5"]), ["assign", "6"]);
	check("variable inconnue : résultat vide", results(["x =", "y * 2 ="]), ["?", "?"]);
	check("fonctions", results(["f(x) = x^2 + 1", "f(3) =", "f(x) ="]), ["function", "10", "?"]);
	check("unités incompatibles : erreur, pas un morceau de la ligne", results(["x = 27", "z = 46 mA", "x² * 3x + z =", "x² * 3x * z ="]), ["assign", "assign", "?", "2.716254 kA"]);
	check("raison de l'échec gardée", ["z = 1 mA", "2 + z =", "1 V + z =", "U / zz =", "b * 2 ="].map((t, i, a) => evaluateBlock(a, S)[i].error?.slice(0, 22)),
		[undefined, "Unexpected type of arg", "Units do not match", "Undefined symbol U", "Undefined symbol b"]);
	check("étiquette avant le calcul", results(["U = 2 V", "Tension totale : 2 * U =", "$U * 3 =$"]), ["assign", "4 V", "6 V"]);
	check("les variables restent dans le bloc", results(["b * 2 ="]), ["?"]);
	check("U défini par sa ligne de calcul, pas par l'ancien résultat", results(["U = 2 * 3 = 99", "U + 1 ="]), ["6", "7"]);
	check("==, <= et >= ignorés", results(["a <= b", "==x=="]), ["text", "text"]);
	check("LaTeX et symboles", results(["$\\frac{10}{4} \\cdot 3 =$", "2 × 3 − 1 ="]), ["7.5", "5"]);

	// --- Réécriture --------------------------------------------------------------
	check("insertions et remplacements", blockEdits([
		"R = 220 ohm",
		"I = 20 mA",
		"U = R * I = 3.3 V",
		"P = U * I =",
		"x =",
		"2 + 2 = 4",
	], S), [
		{ line: 2, from: 11, to: 17, insert: " 4.4 V" },
		{ line: 3, from: 11, to: 11, insert: " 88 mW" },
	]);
	check("erreur : ce qui suit « = » est gardé", blockEdits(["a = 1", "a * zz = 3"], S), []);
	check("texte avec « = » jamais effacé", blockEdits([
		"Note : prix = cher",
		"Loi d'Ohm : U = R · I",
		"si a = b alors c",
		"voir https://a.b/?q=1",
		"TODO: vérifier U = 3 V",
		"x = 27", "z = 46 mA", "x² * 3x + z = 46 mA",
	], S), []);
	check("rien à faire si tout est à jour", blockEdits(["a = 1", "a + 1 = 2"], S), []);
	check("espaces seuls ou en trop : rien à faire", blockEdits(["1 + 1 = 2   ", "U = ", "a = 1", "a * 2 =2"], S), []);
	check("résultat collé à « = » corrigé", blockEdits(["a = 1", "a * 2 =3"], S), [{ line: 1, from: 7, to: 8, insert: " 2" }]);

	// --- Curseur au clic ----------------------------------------------------------
	check("curseur au clic", ["I = 15 mA", "U = R * I = 3.3 V", "2 * U =", "Texte", "", "$\\frac{1}{2} = 0.5$"].map((t) => cursorColumn(t, S)),
		[9, 9, 5, 5, 0, 12]);

	// --- Repérage des blocs dans un document ------------------------------------
	check("blocs calcul / calc", findCalcBlocks([
		"texte",
		"```calcul",
		"a = 1",
		"```",
		"```graph",
		"x",
		"```",
		"~~~calc",
		"b = 2",
		"",
		"~~~",
		"```calculus",
		"```",
		"````calcul",
		"```",
		"c",
		"````",
		"```calcul",
		"non fermé",
	]), [{ start: 1, end: 3 }, { start: 7, end: 10 }, { start: 13, end: 16 }, { start: 17, end: 19 }]);

	// --- LaTeX ------------------------------------------------------------------
	const v = (e: string) => valueToTex(rawEvaluate(e), S);
	check("tex : nombres", [v("10/4"), v("1e20"), v("-1.6e-9"), v("1/0"), v("sqrt(-4)")],
		["2.5", "1 \\times 10^{20}", "-1.6 \\times 10^{-9}", "\\infty", "2i"]);
	check("tex : unités", [v("2.5 mA"), v("100 km/h to m/s"), v("3 m * 4 m"), v("1 uF"), v("5 kohm"), v("90 degree"), v("1 kg m/s^2 to kg m/s^2")],
		["2.5\\,\\mathrm{mA}", "27.77777778\\,\\mathrm{m}/\\mathrm{s}", "12\\,\\mathrm{m}^{2}", "1\\,\\mu\\mathrm{F}",
			"5\\,\\mathrm{k}\\Omega", "90^{\\circ}", "1\\,(\\mathrm{kg}\\cdot\\mathrm{m})/\\mathrm{s}^{2}"]);
	check("tex : virgule décimale", valueToTex(rawEvaluate("2.5 V"), { ...S, decimalComma: true }), "2{,}5\\,\\mathrm{V}");
	const vars = new Set(["R", "C", "f0", "t", "Vcc"]);
	check("tex : expressions", [
		exprToTex("R * I", vars, S),
		exprToTex("1/(2*pi*R*C)", vars, S),
		exprToTex("5 V / 2 kohm", vars, S),
		exprToTex("sin(2*pi*f0*t)", vars, S),
		exprToTex("Vcc / 2", vars, S),
	], [
		"R\\cdot I",
		"\\frac{1}{2\\cdot\\pi\\cdot R\\cdot C}",
		"\\frac{5~\\mathrm{V}}{2~\\mathrm{k}\\Omega}",
		"\\sin\\left(2\\cdot\\pi\\cdot f_{0}\\cdot t\\right)",
		"\\frac{\\mathit{Vcc}}{2}",
	]);
	check("tex : expression illisible", exprToTex("2 +* 3", vars, S), null);
	return fail;
}
