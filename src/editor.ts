// Intégration CodeMirror 6 : résultat « fantôme » + Tab pour l'insérer.
import { ChangeSet, EditorState, Extension, Prec, RangeSetBuilder, StateEffect, StateField, Transaction, TransactionSpec } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType, keymap } from "@codemirror/view";
import { blockEdits, findCalcBlocks } from "./block";
import { CalcMatch, CalcSettings, findCalc } from "./core";
import { scopeKey, walkDocument } from "./document";
import { GraphSpec, renderGraph, specForDefinition } from "./graph";
import { t } from "./i18n";

export const refreshEffect = StateEffect.define<null>();

interface Located extends CalcMatch { lineFrom: number; }

function* docLines(state: EditorState, upTo: number): Generator<string> {
	const doc = state.doc;
	const last = Math.min(upTo, doc.lines);
	for (let i = 1; i <= last; i++) yield doc.line(i).text;
}

/** Calculs présents dans les lignes [fromLine, toLine]. */
export function computeCalcs(state: EditorState, settings: CalcSettings, fromLine: number, toLine: number): Located[] {
	const out: Located[] = [];
	walkDocument(docLines(state, toLine), settings, (n, text, scope) => {
		if (n < fromLine) return;
		const m = findCalc(text, scope, settings);
		if (m) out.push({ ...m, lineFrom: state.doc.line(n).from });
	});
	return out;
}

/** Calcul sur lequel se trouve le curseur (curseur entre « = » et la fin des espaces). */
export function calcAtCursor(state: EditorState, settings: CalcSettings): Located | null {
	const sel = state.selection;
	if (sel.ranges.length !== 1 || !sel.main.empty) return null;
	const pos = sel.main.head;
	const line = state.doc.lineAt(pos);
	const [m] = computeCalcs(state, settings, line.number, line.number);
	if (!m) return null;
	const rel = pos - line.from;
	return rel >= m.from && rel <= m.to ? m : null;
}

export function insertCalc(view: EditorView, m: Located): void {
	const from = m.lineFrom + m.from;
	const to = m.lineFrom + m.to;
	const text = " " + m.result;
	view.dispatch({
		changes: { from, to, insert: text },
		selection: { anchor: from + text.length },
		userEvent: "input.calcul-inline",
	});
}

class GhostWidget extends WidgetType {
	constructor(readonly text: string, readonly m: Located) { super(); }
	eq(other: GhostWidget) {
		return other.text === this.text && other.m.lineFrom === this.m.lineFrom && String(other.m.hidden) === String(this.m.hidden);
	}
	toDOM(view: EditorView): HTMLElement {
		const span = createSpan({ cls: "calcul-inline-ghost", text: this.text, attr: { "aria-label": t("ghost.hint") } });
		span.addEventListener("mousedown", (e) => {
			e.preventDefault();
			insertCalc(view, this.m);
		});
		if (!this.m.hidden?.length) return span;
		// Avertissement à côté du résultat, jamais inséré dans la note.
		const wrap = createSpan();
		wrap.append(span, createSpan({
			cls: "calcul-warning", text: ` ⚠ ${t("warn.hidden", this.m.hidden.join(", "))}`, attr: { "aria-label": t("warn.hidden.hint") },
		}));
		return wrap;
	}
	ignoreEvent() { return false; }
}

export function buildExtension(getSettings: () => CalcSettings): Extension {
	const plugin = ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			constructor(view: EditorView) { this.decorations = this.build(view); }
			update(u: ViewUpdate) {
				if (u.docChanged || u.viewportChanged ||
					u.transactions.some((t) => t.effects.some((e) => e.is(refreshEffect)))) {
					this.decorations = this.build(u.view);
				}
			}
			build(view: EditorView): DecorationSet {
				const b = new RangeSetBuilder<Decoration>();
				const { state } = view;
				const vr = view.visibleRanges;
				if (!vr.length) return b.finish();
				const first = state.doc.lineAt(vr[0].from).number;
				const last = state.doc.lineAt(vr[vr.length - 1].to).number;
				for (const m of computeCalcs(state, getSettings(), first, last)) {
					const pos = m.lineFrom + m.to;
					const text = (m.to > m.from ? "" : " ") + m.result;
					b.add(pos, pos, Decoration.widget({ widget: new GhostWidget(text, m), side: 1 }));
				}
				return b.finish();
			}
		},
		{ decorations: (v) => v.decorations },
	);

	// Priorité maximale : passe avant LaTeX Suite, mais ne prend Tab que si un
	// résultat est en attente sous le curseur.
	const keys = Prec.highest(
		keymap.of([{
			key: "Tab",
			run: (view) => {
				const m = calcAtCursor(view.state, getSettings());
				if (!m) return false;
				insertCalc(view, m);
				return true;
			},
		}]),
	);

	// Graphes sous « f(x) = … » : des widgets « bloc » doivent venir d'un StateField.
	const buildGraphs = (state: EditorState): DecorationSet => {
		const settings = getSettings();
		const b = new RangeSetBuilder<Decoration>();
		if (!settings.graphsUnderFunctions) return b.finish();
		walkDocument(docLines(state, state.doc.lines), settings, (n, text, scope) => {
			if (!/\(\s*[A-Za-z_]\w*\s*\)\s*=/.test(text)) return;
			const spec = specForDefinition(text, scope, settings);
			if (!spec) return;
			const key = text + "|" + scopeKey(scope) + "|" + JSON.stringify(settings);
			const line = state.doc.line(n);
			b.add(line.to, line.to, Decoration.widget({ widget: new GraphWidget(spec, key, getSettings), block: true, side: 1 }));
		});
		return b.finish();
	};
	const graphs = StateField.define<DecorationSet>({
		create: buildGraphs,
		update: (deco, tr) =>
			tr.docChanged || tr.effects.some((e) => e.is(refreshEffect)) ? buildGraphs(tr.state) : deco,
		provide: (f) => EditorView.decorations.from(f),
	});

	return [plugin, keys, graphs, blockResultsFilter(getSettings)];
}

/**
 * Blocs ```calcul : quand l'utilisateur modifie la note, les résultats écrits
 * après les « = » sont mis à jour dans la MÊME transaction. Un Ctrl+Z annule donc
 * la frappe et ses résultats d'un coup, et rien ne boucle.
 *
 * Un bloc voit les variables de la note au-dessus de lui : une modification
 * peut donc changer le bloc où elle a lieu et tous ceux en dessous, jamais ceux
 * au-dessus. On recalcule ceux-là et on ne récrit que les résultats qui diffèrent.
 *
 * Seules les modifications faites au clavier ou à la souris comptent : rien
 * n'est réécrit à l'ouverture, ni quand le fichier change sur disque ou par
 * synchronisation.
 */
export function blockResultsFilter(getSettings: () => CalcSettings): Extension {
	return EditorState.transactionFilter.of((tr): Transaction | readonly (Transaction | TransactionSpec)[] => {
		if (!tr.docChanged) return tr;
		if (!(tr.isUserEvent("input") || tr.isUserEvent("delete") || tr.isUserEvent("move"))) return tr;
		const settings = getSettings();
		if (!settings.writeBlockResults) return tr;

		const doc = tr.newDoc;
		// Première ligne modifiée (numéro à partir de 1) : les blocs qui finissent
		// avant ne peuvent pas changer.
		let firstTouched = Infinity;
		tr.changes.iterChangedRanges((_fa, _ta, fromB) => {
			firstTouched = Math.min(firstTouched, doc.lineAt(fromB).number);
		});

		// Rien à faire sans bloc ```calcul qui contient la modification ou la suit
		// (repérage rapide, sans aucun calcul).
		if (!findCalcBlocks(doc.iterLines()).some((b) => b.end + 1 >= firstTouched)) return tr;

		// Positions (dans le nouveau document) effacées par l'utilisateur. Un résultat
		// qu'il vient d'effacer, même en partie, n'est pas récrit tout de suite : sinon
		// Retour arrière ou Suppr dans un résultat ne ferait rien. Il revient à la
		// prochaine modification si la ligne finit encore par « = ».
		const erased: number[] = [];
		if (tr.isUserEvent("delete")) tr.changes.iterChangedRanges((_fa, _ta, fromB) => { erased.push(fromB); });

		const changes: { from: number; to: number; insert: string }[] = [];
		walkDocument(doc.iterLines(), settings, () => {}, (fence, content, scope) => {
			// Lignes du bloc : fence + 1 … fence + content.length ; fermeture juste après.
			if (fence + content.length + 1 < firstTouched) return;
			for (const e of blockEdits(content, settings, scope)) {
				const line = doc.line(fence + 1 + e.line);
				const from = line.from + e.from;
				const to = line.from + e.to;
				if (erased.some((pos) => pos >= from && pos <= to)) continue;
				changes.push({ from, to, insert: e.insert });
			}
		});
		if (!changes.length) return tr;

		// Le curseur placé juste avant un résultat inséré passe après lui.
		const ours = ChangeSet.of(changes, doc.length);
		return [tr, { changes: ours, sequential: true, selection: tr.newSelection.map(ours, 1) }];
	});
}

class GraphWidget extends WidgetType {
	constructor(readonly spec: GraphSpec, readonly key: string, readonly getSettings: () => CalcSettings) { super(); }
	eq(other: GraphWidget) { return other.key === this.key; }
	toDOM(): HTMLElement {
		const div = createDiv({ cls: "calcul-graph-block" });
		renderGraph(div, this.spec, this.getSettings());
		return div;
	}
	ignoreEvent() { return true; }
}
