// Rendu d'un bloc ```calcul : chaque ligne en LaTeX, résultats recalculés à
// chaque affichage (mode lecture, Live Preview, export PDF).
import { BlockLine, evaluateBlock, isProse, keptText } from "./block";
import { CalcSettings, Scope } from "./core";
import { t } from "./i18n";
import { exprToTex, valueToTex, varTex } from "./tex";

/** Rend du LaTeX en ligne (renderMath d'Obsidian ; simulé dans les tests). */
export type TexRenderer = (tex: string) => HTMLElement;

const LABEL_VAR = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*$/;

function lineVars(l: BlockLine): Set<string> {
	const s = new Set(l.names);
	if (l.name) s.add(l.name);
	for (const p of l.params ?? []) s.add(p);
	return s;
}

function addMath(parent: HTMLElement, tex: string, renderTex: TexRenderer): void {
	parent.appendChild(renderTex(tex));
}

function renderDefinition(row: HTMLElement, l: BlockLine, settings: CalcSettings, renderTex: TexRenderer): void {
	const rhs = exprToTex(l.expr ?? "", lineVars(l), settings);
	if (rhs === null || !l.name) row.setText(l.text);
	else {
		const lhs = l.params ? `${varTex(l.name)}\\left(${l.params.map(varTex).join(",")}\\right)` : varTex(l.name);
		addMath(row, `${lhs} = ${rhs}`, renderTex);
	}
	if (l.error !== undefined) {
		row.appendText(" ");
		renderError(row, l.error);
	}
	renderHidden(row, l);
}

/** Raison lisible d'un échec, à partir du message de mathjs. */
function errorReason(message: string | undefined): string {
	const m = message ?? "";
	if (/units? do(es)? not match|actual: Unit|expected: Unit/i.test(m)) return t("block.err.units");
	const u = /Undefined (?:symbol|function) (\S+)/.exec(m);
	if (u) return t("block.err.undefined", u[1]);
	if (/Unexpected|Parenthesis|Value expected|end of expression/i.test(m)) return t("block.err.syntax");
	return "";
}

/** Avertissement : variable qui cache une unité (« 2 A » avec A défini). */
function renderHidden(row: HTMLElement, l: BlockLine): void {
	if (!l.hidden?.length) return;
	row.createSpan({ cls: "calcul-warning", text: ` ⚠ ${t("warn.hidden", l.hidden.join(", "))}`, attr: { "aria-label": t("warn.hidden.hint") } });
}

/** « ? » rouge suivi de la raison de l'échec, quand elle est connue. */
function renderError(row: HTMLElement, message: string | undefined): void {
	const reason = errorReason(message);
	row.createSpan({ cls: "calcul-block-error", text: "?", attr: { "aria-label": reason || t("block.error") } });
	if (reason) row.createSpan({ cls: "calcul-block-reason", text: ` (${reason})` });
}

function renderCalc(row: HTMLElement, l: BlockLine, settings: CalcSettings, renderTex: TexRenderer): void {
	const slotFrom = l.slot?.from ?? l.text.length;
	const start = l.start ?? 0;
	const label = l.text.slice(0, start).replace(/\$/g, "");
	const named = LABEL_VAR.exec(label);
	if (!named && label.trim()) row.createSpan({ cls: "calcul-block-label", text: label.trim() + " " });
	const expr = exprToTex(l.expr ?? "", lineVars(l), settings);
	if (expr === null) {
		row.createSpan({ cls: "calcul-block-source", text: l.text.slice(start, slotFrom).replace(/\$/g, "").trim() + " " });
	} else {
		addMath(row, `${named ? varTex(named[1]) + " = " : ""}${expr} =`, renderTex);
	}
	row.appendText(" ");
	if (l.result === undefined) {
		// Ancien résultat gardé dans la note : affiché barré, il n'est plus valable.
		const kept = keptText(l);
		if (kept) row.createSpan({ cls: "calcul-block-stale", text: `${kept} ` });
		renderError(row, l.error);
		renderHidden(row, l);
		return;
	}
	const res = row.createSpan({ cls: "calcul-block-result" });
	addMath(res, valueToTex(l.value, settings), renderTex);
	renderHidden(row, l);
}

/** `scope` : variables de la note définies au-dessus du bloc. */
export function renderCalcBlock(el: HTMLElement, source: string, settings: CalcSettings, renderTex: TexRenderer, scope?: Scope): void {
	const box = el.createDiv({ cls: "calcul-block" });
	// data-line : index de la ligne dans le bloc, pour placer le curseur au clic.
	evaluateBlock(source.split("\n"), settings, scope).forEach((l, i) => {
		const attr = { "data-line": i };
		if (l.kind === "blank") { box.createDiv({ cls: "calcul-block-blank", attr }); return; }
		const kind = isProse(l, settings) ? "text" : l.kind;
		const row = box.createDiv({ cls: `calcul-block-line calcul-block-${kind}`, attr });
		if (kind === "text") row.setText(l.text);
		else if (l.kind === "calc") renderCalc(row, l, settings, renderTex);
		else renderDefinition(row, l, settings, renderTex);
	});
}
