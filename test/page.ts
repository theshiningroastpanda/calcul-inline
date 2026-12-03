// Page de test : éditeur CodeMirror + mode lecture + graphes, pilotée par e2e.mjs.
import "./dom-shim";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { buildExtension, refreshEffect } from "../src/editor";
import { DEFAULT_SETTINGS, Scope } from "../src/core";
import { walkDocument } from "../src/document";
import { parseGraphBlock, renderGraph } from "../src/graph";
import { calcBlockScope, makePostProcessor } from "../src/reading";
import { setLocale } from "../src/i18n";
import { renderCalcBlock } from "../src/blockview";

const settings = { ...DEFAULT_SETTINGS };
const api = {
	editor(doc: string) {
		const view = new EditorView({
			state: EditorState.create({ doc, extensions: [buildExtension(() => settings), history(), keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab])] }),
			parent: document.body,
		});
		return {
			doc: () => view.state.doc.toString(),
			insertTop: (text: string) => view.dispatch({ changes: { from: 0, insert: text } }),
			// Modification « externe » (synchronisation, fichier changé sur disque) : sans userEvent
			replaceAll: (text: string) => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }),
			cursor: () => view.state.selection.main.head,
			setWriteBlockResults: (v: boolean) => { settings.writeBlockResults = v; },
			toggleGraphs: () => { settings.graphsUnderFunctions = !settings.graphsUnderFunctions; view.dispatch({ effects: refreshEffect.of(null) }); },
		};
	},
	reading(md: string, sections: { html: string; lineStart: number; lineEnd: number }[]) {
		const pp = makePostProcessor(() => settings);
		return sections.map((s) => {
			const el = document.body.appendChild(document.createElement("div"));
			el.innerHTML = s.html;
			pp(el, { getSectionInfo: () => ({ text: md, lineStart: s.lineStart, lineEnd: s.lineEnd }) } as never);
			return el.innerText;
		});
	},
	graph(defs: string[], block: string, theme: string) {
		let scope: Scope = new Map();
		walkDocument([...defs, "x"], settings, (_n, _t, sc) => { scope = sc; });
		const col = document.body.appendChild(document.createElement("div"));
		col.className = theme + " col";
		renderGraph(col, parseGraphBlock(block, scope, settings), settings);
		return col;
	},
	// Bloc ```calcul : le LaTeX est remplacé par son texte entre crochets.
	// `note` + `lineStart` : le bloc est dans une note, il voit les variables au-dessus.
	block(source: string, note?: string, lineStart?: number) {
		const el = document.body.appendChild(document.createElement("div"));
		const scope = note === undefined ? undefined : calcBlockScope(note, lineStart ?? null, source, settings);
		renderCalcBlock(el, source, settings, (tex) => {
			const s = document.createElement("span");
			s.className = "tex";
			s.textContent = `[${tex}]`;
			return s;
		}, scope);
		return [...el.querySelectorAll(".calcul-block > div")].map((d) => d.textContent);
	},
	setLocale,
};
(window as unknown as { api: typeof api }).api = api;
