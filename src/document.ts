// Parcours d'une note : frontmatter, blocs de code, variables. Pur, testable en Node.
//
// Les variables descendent : une ligne voit celles définies au-dessus d'elle,
// dans le texte comme dans les blocs ```calcul. Un bloc ```calcul démarre avec
// les variables de la note au-dessus de lui, et le texte qui suit voit celles
// qu'il définit.
import { BLOCK_LANGUAGES, runBlock } from "./block";
import { CalcSettings, Scope, readAssignment } from "./core";

/**
 * Appelée pour chaque bloc ```calcul : `fenceLine` est le numéro (à partir de 1)
 * de sa ligne d'ouverture, `content` ses lignes, `scope` les variables connues
 * juste avant lui (ne pas modifier).
 */
export type BlockVisitor = (fenceLine: number, content: string[], scope: Scope) => void;

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)/;

/**
 * Parcourt une note ligne par ligne. `visit` est appelé pour chaque ligne de
 * texte « normale » avec les variables définies au-dessus ; `onBlock` pour
 * chaque bloc ```calcul. Les autres blocs de code et le frontmatter sont ignorés.
 */
export function walkDocument(
	lines: Iterable<string>,
	settings: CalcSettings,
	visit: (lineNo: number, text: string, scope: Scope) => void,
	onBlock?: BlockVisitor,
): void {
	const scope: Scope = new Map();
	let n = 0;
	let inFront = false;
	let open: { fence: string; calc: boolean; line: number; content: string[] } | null = null;

	const closeBlock = () => {
		if (open?.calc) {
			onBlock?.(open.line, open.content, scope);
			for (const [k, v] of runBlock(open.content, settings, scope).scope) scope.set(k, v);
		}
		open = null;
	};

	for (const text of lines) {
		n++;
		if (n === 1 && text.trim() === "---") { inFront = true; continue; }
		if (inFront) { if (/^(---|\.\.\.)\s*$/.test(text)) inFront = false; continue; }
		// Mêmes règles que findCalcBlocks : la fermeture reprend le caractère de
		// l'ouverture, au moins aussi long, sans langage.
		const f = FENCE.exec(text);
		if (open) {
			if (f && f[1][0] === open.fence[0] && f[1].length >= open.fence.length && !f[2]) closeBlock();
			else open.content.push(text);
			continue;
		}
		if (f) {
			open = { fence: f[1], calc: BLOCK_LANGUAGES.includes(f[2].toLowerCase()), line: n, content: [] };
			continue;
		}
		visit(n, text, scope);
		const a = readAssignment(text, scope, settings);
		if (a) scope.set(a[0], a[1]);
	}
	// Bloc non fermé : il va jusqu'à la fin de la note.
	closeBlock();
}

/** Empreinte des variables : change dès qu'une valeur ou une fonction change. */
export function scopeKey(scope: Scope): string {
	return [...scope].map(([k, v]) => k + "=" + String((v as { syntax?: string })?.syntax ?? v)).join(";");
}
