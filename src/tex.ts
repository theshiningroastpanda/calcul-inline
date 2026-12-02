// Affichage LaTeX des valeurs et des expressions (pour MathJax). Pur, testable en Node.
import { CalcSettings, formatValue, isConstName, isUnitName, normalize, parseForTex } from "./core";

interface TexNode {
	type: string;
	name?: string;
	fn?: { name?: string };
	args?: TexNode[];
	toTex(options: object): string;
}

const PREFIX_TEX: Record<string, string> = { u: "\\mu" };

/** Nom d'unité mathjs → LaTeX : « kohm » → \mathrm{k}\Omega, « uF » → \mu\mathrm{F}. */
export function unitTex(name: string): string {
	if (/^deg(rees?)?$/.test(name)) return "^{\\circ}";
	const ohm = /^(.*)ohm$/.exec(name);
	if (ohm) return ohm[1] ? `${PREFIX_TEX[ohm[1]] ?? `\\mathrm{${ohm[1]}}`}\\Omega` : "\\Omega";
	const micro = /^u(.+)$/.exec(name);
	if (micro && isUnitName(micro[1])) return `\\mu\\mathrm{${micro[1]}}`;
	return `\\mathrm{${name}}`;
}

/** Nom de variable → LaTeX : « f0 » → f_{0}, « Vcc » → \mathit{Vcc}. */
export function varTex(name: string): string {
	const m = /^([A-Za-z]+?)_?(\d+)$/.exec(name);
	const base = m ? m[1] : name.replace(/_/g, "\\_");
	const tex = base.length > 1 ? `\\mathit{${base}}` : base;
	return m ? `${tex}_{${m[2]}}` : tex;
}

function numberTex(s: string): string {
	return s
		.replace(/-?Infinity/g, (m) => (m.startsWith("-") ? "-\\infty" : "\\infty"))
		.replace(/(\d+(?:\.\d+)?)e\+?(-?\d+)/g, "$1 \\times 10^{$2}");
}

function unitsTex(s: string): string {
	return s
		.replace(/\s*\/\s*/g, "/")
		.replace(/[A-Za-z_]+/g, (u) => unitTex(u))
		.replace(/\^\s*(-?[\d.]+)/g, "^{$1}")
		.replace(/\s+/g, "\\cdot ")
		.replace(/\\cdot (?=[\\(])/g, "\\cdot");
}

function comma(tex: string, settings: CalcSettings): string {
	return settings.decimalComma ? tex.replace(/(\d)\.(\d)/g, "$1{,}$2") : tex;
}

/** Résultat d'un calcul → LaTeX : « 2.5 mA » → 2.5\,\mathrm{mA}, « 1e+20 » → 1 \times 10^{20}. */
export function valueToTex(v: unknown, settings: CalcSettings): string {
	const s = formatValue(v, { ...settings, decimalComma: false });
	const unit = (v as { type?: string } | null)?.type === "Unit"
		? /^(-?(?:[\d.]+(?:e[+-]?\d+)?|Infinity))\s+(.+)$/.exec(s)
		: null;
	if (!unit) return comma(numberTex(s), settings);
	const num = numberTex(unit[1]);
	const units = unitsTex(unit[2]);
	return comma(units.startsWith("^") ? num + units : `${num}\\,${units}`, settings);
}

/**
 * Expression d'une note → LaTeX, ou null si elle est illisible. `vars` sont les
 * noms définis dans le bloc : ils s'affichent en italique même quand ils
 * ressemblent à une unité (« C », « t »…).
 */
export function exprToTex(expr: string, vars: Set<string>, settings: CalcSettings): string | null {
	const handler = (node: TexNode, options: object): string | undefined => {
		if (node.type === "SymbolNode" && node.name) {
			const n = node.name;
			if (isConstName(n) && !vars.has(n)) return undefined;
			const tex = vars.has(n) || !isUnitName(n) ? varTex(n) : unitTex(n);
			// Espace devant une lettre : « \cdot R » et non « \cdotR ».
			return /^[A-Za-z]/.test(tex) ? " " + tex : tex;
		}
		if (node.type === "FunctionNode" && node.fn?.name && vars.has(node.fn.name)) {
			const args = (node.args ?? []).map((a) => a.toTex(options)).join(",");
			return `${varTex(node.fn.name)}\\left(${args}\\right)`;
		}
		return undefined;
	};
	try {
		const tex = parseForTex(normalize(expr, settings)).toTex({ parenthesis: "auto", implicit: "hide", handler });
		return comma(tex.trim().replace(/([{(]) (?=[A-Za-z])/g, "$1"), settings);
	} catch {
		return null;
	}
}
