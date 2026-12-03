// Bloc ```calcul : analyse, résultats écrits dans la note, rendu LaTeX.
import { DEFAULT_SETTINGS as S } from "../src/core";
import { blockEdits, cursorColumn, evaluateBlock, findCalcBlocks } from "../src/block";
import { exprToTex, valueToTex, varTex } from "../src/tex";
import { findCalc, rawEvaluate, unitsHiddenBy } from "../src/core";
import { walkDocument } from "../src/document";
import { calcBlockScope } from "../src/reading";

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
	check("tex : indices", ["R_1", "R1", "f0", "U_max", "V_cc", "Vcc", "x", "a_b_c", "U_max2"].map(varTex),
		["R_{1}", "R_{1}", "f_{0}", "U_{\\mathrm{max}}", "V_{\\mathrm{cc}}", "\\mathit{Vcc}", "x", "a_{\\mathrm{b\\_c}}", "U_{\\mathrm{max2}}"]);
	check("tex : indice dans une expression", exprToTex("U_max / R_1", new Set(["U_max", "R_1"]), S), "\\frac{U_{\\mathrm{max}}}{R_{1}}");

	// --- Ohm écrit avec une majuscule ou en symbole ---------------------------------
	check("Ohm, kOhm, Ω", results([
		"R_1 = 15 Ohm", "R_2 = 20 Ohm", "R = R_1 + R_2 =",
		"x = 1 kOhm", "x =", "y = 2 Ω", "y =", "z = 3 Ohms", "z =", "15Ohm + 1 MOhm =",
	]), ["assign", "assign", "35 ohm", "assign", "1 kohm", "assign", "2 ohm", "assign", "3 ohm", "1.000015 Mohm"]);
	check("tex : Ohm affiché Ω", exprToTex("15 Ohm", new Set(), S), "15~\\Omega");
	check("une variable qui contient Ohm n'est pas touchée", results(["Ohm_total = 2", "Ohm_total * 3 ="]), ["assign", "6"]);

	// --- Variables de la note dans les blocs, et dans l'autre sens -------------------
	const docRun = (doc: string[]) => {
		const out: string[] = [];
		walkDocument(doc, S, (n, text, scope) => {
			const m = findCalc(text, scope, S);
			if (m) out.push(`L${n} ${m.result}`);
		}, (fence, content, scope) => {
			evaluateBlock(content, S, scope).forEach((l, i) => { if (l.slot) out.push(`L${fence + 1 + i} ${l.result ?? "?"}`); });
		});
		return out;
	};
	check("note → bloc → texte, et redéfinition dans le bloc", docRun([
		"R = 220 ohm",          // 1
		"",                     // 2
		"```calcul",            // 3
		"I = 15 mA",            // 4
		"U = R * I =",          // 5
		"R = 1 kohm",           // 6
		"U2 = R * I =",         // 7
		"```",                  // 8
		"",                     // 9
		"P = R * I =",          // 10
		"U + U2 =",             // 11
	]), ["L5 3.3 V", "L7 15 V", "L10 15 V", "L11 18.3 V"]);
	check("seulement les variables au-dessus du bloc", docRun(["```calc", "a * 2 =", "```", "a = 5"]), ["L2 ?"]);
	check("un 2e bloc voit le 1er, une fonction du texte est utilisable", docRun([
		"f(x) = x^2", "```calc", "b = f(3)", "```", "```calc", "b + 1 =", "```",
	]), ["L6 10"]);
	check("autres blocs de code toujours ignorés", docRun(["```js", "c = 4", "```", "```calc", "c =", "```"]), ["L5 ?"]);
	check("bloc non fermé : jusqu'à la fin", docRun(["d = 2", "```calc", "d * 3 ="]), ["L3 6"]);
	check("« ``` » avec langage ne ferme pas un bloc", docRun(["```calc", "g = 1", "```js", "g + 1 =", "```", "g ="]), ["L4 2", "L6 1"]);
	const note = "a = 1\n```calc\nx = a\n```\na = 2\n```calc\nx = a\n```\n```calc\ny = 3\n```";
	const aOf = (lineStart: number | null, source: string) => String(calcBlockScope(note, lineStart, source, S).get("a"));
	check("rendu : variables au-dessus d'un bloc", [aOf(1, "x = a"), aOf(5, "x = a"), aOf(8, "y = 3")], ["1", "2", "2"]);
	check("rendu : ligne périmée → bloc retrouvé par son contenu, au plus près", [aOf(4, "x = a"), aOf(6, "x = a"), aOf(0, "y = 3"), aOf(null, "x = a")], ["2", "2", "2", "1"]);
	check("rendu : bloc introuvable → aucune variable", calcBlockScope(note, 2, "z = 9", S).size, 0);
	// --- Ligne « U = R * I = 3.3 V » (résultat inséré) : U suit la formule ----------
	check("résultat inséré dans le texte : la variable suit la formule", docRun([
		"R = 330 ohm", "I = 15 mA", "U = R * I = 3.3 V", "```calc", "U * 2 =", "```", "U =",
	]), ["L5 9.9 V", "L7 4.95 V"]);
	check("formule incalculable : le dernier membre est gardé", docRun(["x = prix * 2 = 10", "x + 1 ="]), ["L2 11"]);
	check("plusieurs membres : le premier qui se calcule", docRun(["y = 2 * 3 = 6 = 6", "y ="]), ["L2 6"]);

	// --- Variable qui cache une unité après un nombre --------------------------------
	const hid = (expr: string, names: string[]) => unitsHiddenBy(expr, new Map(names.map((n) => [n, 1])));
	check("unité cachée : détection", [
		hid("2 A", ["A"]), hid("2A * 3", ["A"]), hid("2 A", []), hid("A * 2", ["A"]), hid("3 m + 2 s", ["m", "s"]),
		hid("2 kohm", ["k"]), hid("1e3 V", ["V"]), hid("2 m(3)", ["m"]), hid("x2 m", ["m"]), hid("2 R", ["R"]), hid("2 A + 3 A", ["A"]),
	], [["A"], ["A"], [], [], ["m", "s"], [], ["V"], [], [], [], ["A"]]);
	check("unité cachée : sur la ligne du bloc", evaluateBlock(["B = 2 A", "A = 3", "I = 2 A", "I * 2 =", "x = 4 A ="], S).map((l) => l.hidden ?? []),
		[[], [], ["A"], [], ["A"]]);
	check("unité cachée : calcul en texte", findCalc("2 A * 2 =", new Map([["A", 3]]), S)?.hidden, ["A"]);
	check("blockEdits avec les variables de la note", blockEdits(["U = R * 2 ="], S, new Map([["R", rawEvaluate("3 V")]])),
		[{ line: 0, from: 11, to: 11, insert: " 6 V" }]);

	// --- Définition impossible : l'erreur est sur sa ligne ---------------------------
	check("définition en erreur", evaluateBlock(["a = 15 Ohmz", "b = 1 V + 1 mA", "c = 2", "f(x) = x + 1"], S)
		.map((l) => l.error?.slice(0, 22)), ["Undefined symbol Ohmz", "Units do not match", undefined, undefined]);
	return fail;
}
