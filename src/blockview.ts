// Rendu d'un bloc ```calcul : chaque ligne en LaTeX, résultats recalculés à
// chaque affichage (mode lecture, Live Preview, export PDF).
import { BlockLine, evaluateBlock } from "./block";
import { CalcSettings } from "./core";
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
	if (rhs === null || !l.name) { row.setText(l.text); return; }
	const lhs = l.params ? `${varTex(l.name)}\\left(${l.params.map(varTex).join(",")}\\right)` : varTex(l.name);
	addMath(row, `${lhs} = ${rhs}`, renderTex);
}

function renderCalc(row: HTMLElement, l: BlockLine, settings: CalcSettings, renderTex: TexRenderer): void {
	const slotFrom = l.slot?.from ?? l.text.length;
	if (l.result === undefined || l.start === undefined) {
		row.createSpan({ cls: "calcul-block-source", text: l.text.slice(0, slotFrom).replace(/\$/g, "").trim() + " " });
		row.createSpan({ cls: "calcul-block-error", text: "?", attr: { "aria-label": t("block.error") } });
		return;
	}
	const label = l.text.slice(0, l.start).replace(/\$/g, "");
	const named = LABEL_VAR.exec(label);
	if (!named && label.trim()) row.createSpan({ cls: "calcul-block-label", text: label.trim() + " " });
	const expr = exprToTex(l.expr ?? "", lineVars(l), settings);
	if (expr === null) {
		row.createSpan({ cls: "calcul-block-source", text: l.text.slice(l.start, slotFrom).trim() + " " });
	} else {
		addMath(row, `${named ? varTex(named[1]) + " = " : ""}${expr} =`, renderTex);
	}
	row.appendText(" ");
	const res = row.createSpan({ cls: "calcul-block-result" });
	addMath(res, valueToTex(l.value, settings), renderTex);
}

export function renderCalcBlock(el: HTMLElement, source: string, settings: CalcSettings, renderTex: TexRenderer): void {
	const box = el.createDiv({ cls: "calcul-block" });
	// data-line : index de la ligne dans le bloc, pour placer le curseur au clic.
	evaluateBlock(source.split("\n"), settings).forEach((l, i) => {
		const attr = { "data-line": i };
		if (l.kind === "blank") { box.createDiv({ cls: "calcul-block-blank", attr }); return; }
		const row = box.createDiv({ cls: `calcul-block-line calcul-block-${l.kind}`, attr });
		if (l.kind === "text") row.setText(l.text);
		else if (l.kind === "calc") renderCalc(row, l, settings, renderTex);
		else renderDefinition(row, l, settings, renderTex);
	});
}
