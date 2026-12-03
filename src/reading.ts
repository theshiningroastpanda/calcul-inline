// Mode lecture (et export PDF) : ajoute le résultat après les calculs en texte.
import { MarkdownPostProcessorContext } from "obsidian";
import { CalcSettings, Scope, findCalc } from "./core";
import { walkDocument } from "./document";
import { parseGraphBlock, renderGraph, specForDefinition } from "./graph";
import { t as tr } from "./i18n";

// Cache : scope disponible à chaque ligne du dernier document vu.
let cache: { key: string; scopes: Scope[] } | null = null;

function scopeAtLine(text: string, line: number, settings: CalcSettings): Scope {
	const key = `${settings.precision}|${settings.decimalComma}|${text}`;
	if (!cache || cache.key !== key) {
		const scopes: Scope[] = [];
		walkDocument(text.split("\n"), settings, (n, _t, scope) => { scopes[n] = new Map(scope); });
		cache = { key, scopes };
	}
	// Ligne ignorée (code, frontmatter) : on remonte jusqu'à la précédente connue
	return lookup(line) ?? new Map<string, unknown>();
}

function lookup(line: number): Scope | null {
	if (!cache) return null;
	for (let n = line; n > 0; n--) if (cache.scopes[n]) return cache.scopes[n];
	return null;
}

/** Scope si la ligne est du texte normal (pas du code ni du frontmatter). */
function scopeIfNormal(text: string, line: number, settings: CalcSettings): Scope | null {
	scopeAtLine(text, line, settings);
	return cache?.scopes[line] ?? null;
}

const SKIP = "code, pre, .math, mjx-container, .calcul-inline-result, .calcul-block, .frontmatter";

function isEndOfLine(node: Node): boolean {
	let n: Node | null = node.nextSibling;
	while (n) {
		if (n.nodeName === "BR") return true;
		if (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? "").trim()) { n = n.nextSibling; continue; }
		return false;
	}
	// Dernier nœud de son parent : fin de ligne si le parent est un bloc
	const p = node.parentElement;
	return !!p && /^(P|LI|TD|TH|DIV|H[1-6]|BLOCKQUOTE)$/.test(p.nodeName);
}

export function makePostProcessor(getSettings: () => CalcSettings) {
	return (el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const settings = getSettings();
		const info = ctx.getSectionInfo(el);
		// Scope = variables définies jusqu'à la fin de cette section
		const scope: Scope = info ? scopeAtLine(info.text, info.lineEnd + 1, settings) : new Map<string, unknown>();

		const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT);
		const targets: Text[] = [];
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const t = n as Text;
			if (t.parentElement?.closest(SKIP)) continue;
			if (/=\s*$/.test(t.data) && isEndOfLine(t)) targets.push(t);
		}
		for (const t of settings.showInReading ? targets : []) {
			// On reconstitue la ligne visible depuis le début du bloc / dernier <br>
			let line = t.data;
			for (let p = t.previousSibling; p && p.nodeName !== "BR"; p = p.previousSibling) {
				line = (p.textContent ?? "") + line;
			}
			const m = findCalc(line, scope, settings);
			if (!m) continue;
			const res = createSpan({ cls: "calcul-inline-result", text: (/\s$/.test(t.data) ? "" : " ") + m.result });
			if (m.hidden?.length) res.createSpan({ cls: "calcul-warning", text: ` ⚠ ${tr("warn.hidden", m.hidden.join(", "))}` });
			t.after(res);
		}

		// Graphes sous les définitions de fonctions
		if (settings.graphsUnderFunctions && info) {
			const lines = info.text.split("\n");
			for (let i = info.lineStart; i <= info.lineEnd; i++) {
				const sc = scopeIfNormal(info.text, i + 1, settings);
				if (!sc) continue;
				const spec = specForDefinition(lines[i], sc, settings);
				if (spec) renderGraph(el, spec, settings);
			}
		}
	};
}

// Cache : variables connues juste avant chaque bloc ```calcul du dernier document vu.
let blockCache: { key: string; blocks: { fence: number; source: string; scope: Scope }[] } | null = null;

/**
 * Variables de la note définies au-dessus d'un bloc ```calcul. Le bloc est
 * retrouvé par sa ligne d'ouverture (`lineStart`, à partir de 0) ; si elle ne
 * correspond plus (note modifiée depuis), par son contenu, au plus près.
 */
export function calcBlockScope(text: string, lineStart: number | null, source: string, settings: CalcSettings): Scope {
	const key = `${settings.precision}|${settings.decimalComma}|${text}`;
	if (!blockCache || blockCache.key !== key) {
		const blocks: { fence: number; source: string; scope: Scope }[] = [];
		walkDocument(text.split("\n"), settings, () => {}, (fence, content, scope) => {
			blocks.push({ fence, source: content.join("\n"), scope: new Map(scope) });
		});
		blockCache = { key, blocks };
	}
	const { blocks } = blockCache;
	const at = lineStart === null ? undefined : blocks.find((b) => b.fence === lineStart + 1);
	if (at && at.source === source) return at.scope;
	const same = blocks.filter((b) => b.source === source);
	const target = lineStart === null ? 0 : lineStart + 1;
	same.sort((a, b) => Math.abs(a.fence - target) - Math.abs(b.fence - target));
	return same[0]?.scope ?? at?.scope ?? new Map<string, unknown>();
}

/** Bloc ```graph / ```graphe */
export function makeGraphBlockProcessor(getSettings: () => CalcSettings) {
	return (source: string, el: HTMLElement, ctx: MarkdownPostProcessorContext) => {
		const settings = getSettings();
		const info = ctx.getSectionInfo(el);
		const scope: Scope = info ? scopeAtLine(info.text, info.lineStart + 1, settings) : new Map<string, unknown>();
		renderGraph(el, parseGraphBlock(source, scope, settings), settings);
	};
}
