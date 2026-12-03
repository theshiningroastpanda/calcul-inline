// Bloc ```calcul (alias ```calc) : pur, sans Obsidian, testable en Node.
//
// Chaque ligne est une définition (« R = 220 ohm », « f(x) = x^2 »), un calcul
// (ligne qui contient un « = » de résultat : « U = R * I = », « 2 * U = 6.6 V »),
// du texte ou une ligne vide. Le bloc voit les variables de la note définies
// au-dessus de lui, et le texte en dessous voit celles du bloc.
//
// Pour un calcul, tout ce qui suit le dernier « = » est le « résultat » : il
// appartient au plugin, qui le réécrit quand le bloc change.
import { CalcSettings, Scope, evaluateExpr, formatValue, isReservedName, normalize, plausibleStart, readAssignment, splitOnEquals, unitsHiddenBy } from "./core";

export const BLOCK_LANGUAGES = ["calcul", "calc"];

export interface BlockLine {
	kind: "blank" | "text" | "assign" | "function" | "calc";
	text: string;
	/** Calcul : zone du résultat dans la ligne (après le dernier « = »). */
	slot?: { from: number; to: number };
	/** Calcul : début de l'expression évaluée. */
	start?: number;
	/** Expression évaluée (syntaxe mathjs). */
	expr?: string;
	/** Définition : nom de la variable ou de la fonction, et ses paramètres. */
	name?: string;
	params?: string[];
	/** Calcul réussi : résultat texte (écrit dans la note) et valeur brute. */
	result?: string;
	value?: unknown;
	/** Calcul en échec : raison (message de mathjs, peut être vide). */
	error?: string;
	/** Noms des variables et fonctions connues à cette ligne. */
	names: Set<string>;
	/** Variables qui cachent une unité après un nombre (« 2 A » avec A défini). */
	hidden?: string[];
}

const IDENT = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*$/;
const FN_HEAD = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*(?:\s*,\s*[A-Za-z_][A-Za-z0-9_]*)*)\s*\)\s*$/;

/** Index des « = » isolés (pas ==, <=, >=, !=), même règle que splitOnEquals. */
function equalsPositions(s: string): number[] {
	const out: number[] = [];
	let pos = -1;
	for (const part of splitOnEquals(s).slice(0, -1)) {
		pos += part.length + 1;
		out.push(pos);
	}
	return out;
}

/** Définition sans résultat : « nom = expr » ou « f(x) = expr ». */
function isDefinition(parts: string[]): boolean {
	if (parts.length !== 2 || !parts[1].trim()) return false;
	const id = IDENT.exec(parts[0]);
	if (id) return !isReservedName(id[1]);
	return FN_HEAD.test(parts[0]);
}

/**
 * Évalue un bloc. `initial` : variables de la note définies au-dessus du bloc
 * (une définition dans le bloc les remplace à partir de sa ligne). Renvoie aussi
 * les variables connues à la fin du bloc, pour le texte qui suit.
 */
export function runBlock(lines: string[], settings: CalcSettings, initial?: Scope): { lines: BlockLine[]; scope: Scope } {
	const scope: Scope = new Map(initial);
	const out: BlockLine[] = [];
	for (const text of lines) {
		const names = new Set(scope.keys());
		if (!text.trim()) { out.push({ kind: "blank", text, names }); continue; }
		const eqs = equalsPositions(text);
		const parts = splitOnEquals(text);
		if (!eqs.length) { out.push({ kind: "text", text, names }); continue; }

		if (isDefinition(parts)) {
			const fn = FN_HEAD.exec(parts[0]);
			// Avant d'enregistrer la variable : « A = 2 A » parle de l'unité A.
			const hiddenBefore = fn ? [] : unitsHiddenBy(normalize(parts[1].trim(), settings), scope);
			const a = readAssignment(text, scope, settings);
			if (a) scope.set(a[0], a[1]);
			const def: BlockLine = {
				kind: fn ? "function" : "assign", text, names,
				name: fn ? fn[1] : IDENT.exec(parts[0])?.[1],
				params: fn ? fn[2].split(",").map((p) => p.trim()) : undefined,
				expr: parts[1].trim(),
			};
			// Variable impossible à définir : la raison est gardée pour l'afficher sur
			// sa ligne (sinon l'erreur n'apparaît que plus bas, « inconnu : R_1 »).
			if (hiddenBefore.length) def.hidden = hiddenBefore;
			if (!a && !fn) {
				const r = evaluateExpr(normalize(def.expr ?? "", settings), scope);
				def.error = "error" in r ? r.error : "";
			}
			out.push(def);
			continue;
		}

		// Calcul : le résultat suit le dernier « = »
		const last = eqs[eqs.length - 1];
		// Un « $ » final (calcul LaTeX) reste en place : le résultat va avant.
		const tail = /\$+\s*$/.exec(text.slice(last + 1));
		const to = tail ? last + 1 + tail.index : text.length;
		const line: BlockLine = { kind: "calc", text, names, slot: { from: last + 1, to } };
		// L'expression est tout ce qui précède ce « = » : depuis le « = » précédent
		// (« U = R * I = ») ou le début de ligne, sans « $ » ni étiquette « Texte : ».
		// Pas de recherche dans des morceaux de ligne comme pour une phrase : si
		// l'expression entière échoue, le résultat est une erreur.
		const prev = eqs.length > 1 ? eqs[eqs.length - 2] + 1 : 0;
		const head = /^[\s$]*(?:[^=:$]*\p{L}[^=:$]*:\s+)?/u.exec(text.slice(prev, last))?.[0] ?? "";
		line.start = prev + head.length;
		line.expr = normalize(text.slice(line.start, last).replace(/\$/g, ""), settings);
		// Comme en texte normal : un mot inconnu en tête n'est pas lu comme une unité
		// (« b * 2 » ne donne pas « 2 b », le barn).
		const word = /^[A-Za-z_]\w*/.exec(line.expr)?.[0];
		const hidden = unitsHiddenBy(line.expr, scope);
		if (hidden.length) line.hidden = hidden;
		const r = word && !plausibleStart(line.expr, scope)
			? { error: `Undefined symbol ${word}` }
			: evaluateExpr(line.expr, scope);
		if ("value" in r) {
			line.value = r.value;
			line.result = formatValue(r.value, settings);
		} else {
			line.error = r.error;
		}
		// « U = R * I = … » définit aussi U (avec la valeur calculée, pas l'ancien résultat)
		const def = text.slice(0, last);
		if (equalsPositions(def).length) {
			const a = readAssignment(def, scope, settings);
			if (a) scope.set(a[0], a[1]);
		}
		out.push(line);
	}
	return { lines: out, scope };
}

export function evaluateBlock(lines: string[], settings: CalcSettings, initial?: Scope): BlockLine[] {
	return runBlock(lines, settings, initial).lines;
}

/** Ce qui est écrit après le dernier « = » d'un calcul. */
export function keptText(l: BlockLine): string {
	return l.slot ? l.text.slice(l.slot.from, l.slot.to).trim() : "";
}

/**
 * Calcul en erreur suivi d'autre chose qu'un ancien résultat (« prix = cher ») :
 * c'est du texte, affiché tel quel.
 */
export function isProse(l: BlockLine, settings: CalcSettings): boolean {
	if (l.kind !== "calc" || l.result !== undefined) return false;
	const kept = keptText(l);
	return kept !== "" && !("value" in evaluateExpr(normalize(kept, settings), new Map()));
}

/** Texte attendu après le dernier « = » d'un calcul (vide si erreur, mais jamais écrit). */
export function slotText(l: BlockLine): string {
	return l.result === undefined ? "" : " " + l.result;
}

/**
 * Colonne où placer le curseur quand on clique sur une ligne rendue : fin de
 * ligne pour une définition, juste avant le « = » de résultat pour un calcul.
 */
export function cursorColumn(text: string, settings: CalcSettings): number {
	const l = evaluateBlock([text], settings)[0];
	if (!l.slot) return text.length;
	return text.slice(0, l.slot.from - 1).trimEnd().length;
}

export interface BlockEdit { line: number; from: number; to: number; insert: string }

/** Modifications à faire pour que les résultats écrits soient à jour. */
export function blockEdits(lines: string[], settings: CalcSettings, initial?: Scope): BlockEdit[] {
	const edits: BlockEdit[] = [];
	evaluateBlock(lines, settings, initial).forEach((l, i) => {
		if (!l.slot) return;
		// Calcul en erreur : on ne touche à rien. Ce qui suit le « = » peut être du
		// texte (« prix = cher », une URL…) ; seul un résultat calculé le remplace.
		if (l.result === undefined) return;
		const want = slotText(l);
		const have = l.text.slice(l.slot.from, l.slot.to);
		// Espaces seuls ou en trop : on ne touche à rien (sinon l'espace tapé après
		// « = » disparaîtrait pendant la frappe).
		if (have.trim() !== want.trim()) edits.push({ line: i, from: l.slot.from, to: l.slot.to, insert: want });
	});
	return edits;
}

export interface BlockRange { start: number; end: number }

/**
 * Blocs ```calcul / ```calc d'un document (indices de lignes, 0 = première).
 * `start` est la ligne d'ouverture, `end` celle de fermeture (ou la fin du
 * document si le bloc n'est pas fermé). Le contenu est entre les deux.
 */
export function findCalcBlocks(lines: Iterable<string>): BlockRange[] {
	const out: BlockRange[] = [];
	let open: { fence: string; calc: boolean; start: number } | null = null;
	let i = 0;
	for (const text of lines) {
		const f = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/.exec(text);
		if (f) {
			if (!open) {
				open = { fence: f[1], calc: BLOCK_LANGUAGES.includes(f[2].toLowerCase()), start: i };
			} else if (f[1][0] === open.fence[0] && f[1].length >= open.fence.length && !f[2]) {
				if (open.calc) out.push({ start: open.start, end: i });
				open = null;
			}
		}
		i++;
	}
	if (open?.calc) out.push({ start: open.start, end: i });
	return out;
}
