import { App, Editor, MarkdownFileInfo, MarkdownPostProcessorContext, MarkdownRenderChild, MarkdownView, Notice, Plugin, PluginSettingTab, Setting, SettingDefinitionItem, debounce, finishRenderMath, getLanguage, loadMathJax, renderMath } from "obsidian";
import { Extension } from "@codemirror/state";
import { CalcMatch, CalcSettings, DEFAULT_SETTINGS, findCalc } from "./core";
import { scopeKey, walkDocument } from "./document";
import { BLOCK_LANGUAGES, cursorColumn } from "./block";
import { renderCalcBlock } from "./blockview";
import { buildExtension } from "./editor";
import { setLocale, t } from "./i18n";
import { calcBlockScope, makeGraphBlockProcessor, makePostProcessor } from "./reading";

export default class CalculInlinePlugin extends Plugin {
	settings: CalcSettings = { ...DEFAULT_SETTINGS };
	// Même tableau tout au long de la vie du plugin : on le vide/remplit puis
	// workspace.updateOptions() reconfigure les éditeurs ouverts.
	private editorExtensions: Extension[] = [];
	// Blocs ```calcul affichés, pour les redessiner quand une variable de la note
	// au-dessus d'eux change (Obsidian ne les redessine que si leur contenu change).
	private calcBlocks = new Set<RenderedBlock>();

	async onload() {
		setLocale(getLanguage());
		const saved = (await this.loadData()) as Partial<CalcSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...(saved ?? {}) };

		this.editorExtensions.push(buildExtension(() => this.settings));
		this.registerEditorExtension(this.editorExtensions);

		const reading = makePostProcessor(() => this.settings);
		this.registerMarkdownPostProcessor((el, ctx) => {
			if (this.settings.showInReading || this.settings.graphsUnderFunctions) reading(el, ctx);
		});
		const graphBlock = makeGraphBlockProcessor(() => this.settings);
		this.registerMarkdownCodeBlockProcessor("graph", graphBlock);
		this.registerMarkdownCodeBlockProcessor("graphe", graphBlock);
		for (const lang of BLOCK_LANGUAGES) {
			this.registerMarkdownCodeBlockProcessor(lang, async (source, el, ctx) => {
				el.addEventListener("click", (e) => this.editBlockAt(el, ctx, e));
				const block: RenderedBlock = { el, source, ctx, key: "" };
				const info = ctx.getSectionInfo(el);
				await this.renderBlock(block, info?.text ?? null, info?.lineStart ?? null);
				this.calcBlocks.add(block);
				const child = new MarkdownRenderChild(el);
				child.onunload = () => { this.calcBlocks.delete(block); };
				ctx.addChild(child);
			});
		}
		this.registerEvent(this.app.workspace.on("editor-change", debounce(
			(editor: Editor, info: MarkdownView | MarkdownFileInfo) => { void this.refreshBlocks(editor, info); }, 250, true)));

		this.addCommand({
			id: "toggle-graphs",
			name: t("cmd.toggleGraphs"),
			callback: async () => {
				this.settings.graphsUnderFunctions = !this.settings.graphsUnderFunctions;
				await this.saveSettings();
				new Notice(t(this.settings.graphsUnderFunctions ? "notice.graphsShown" : "notice.graphsHidden"));
			},
		});

		this.addCommand({
			id: "insert-result",
			name: t("cmd.insertResult"),
			editorCallback: (editor) => {
				const cur = editor.getCursor();
				const hit: { m: CalcMatch | null } = { m: null };
				const lines = editor.getValue().split("\n").slice(0, cur.line + 1);
				walkDocument(lines, this.settings, (n, text, scope) => {
					if (n === cur.line + 1) hit.m = findCalc(text, scope, this.settings);
				});
				if (!hit.m) {
					new Notice(t("notice.noCalc"));
					return;
				}
				const text = " " + hit.m.result;
				editor.replaceRange(text, { line: cur.line, ch: hit.m.from }, { line: cur.line, ch: hit.m.to });
				editor.setCursor({ line: cur.line, ch: hit.m.from + text.length });
			},
		});

		this.addSettingTab(new CalculInlineSettingTab(this.app, this));
	}

	/** Dessine un bloc ```calcul avec les variables de la note au-dessus de lui. */
	private async renderBlock(block: RenderedBlock, text: string | null, lineStart: number | null): Promise<void> {
		const scope = text === null ? new Map<string, unknown>() : calcBlockScope(text, lineStart, block.source, this.settings);
		block.key = scopeKey(scope);
		await loadMathJax();
		block.el.empty();
		renderCalcBlock(block.el, block.source, this.settings, (tex) => renderMath(tex, false), scope);
		await finishRenderMath();
	}

	/** Après une modification : redessine les blocs dont les variables au-dessus ont changé. */
	private async refreshBlocks(editor: Editor, info: MarkdownView | MarkdownFileInfo): Promise<void> {
		const container = info instanceof MarkdownView ? info.containerEl : null;
		const text = editor.getValue();
		for (const block of this.calcBlocks) {
			if (!block.el.isConnected || (container && !container.contains(block.el))) continue;
			const lineStart = block.ctx.getSectionInfo(block.el)?.lineStart ?? null;
			const key = scopeKey(calcBlockScope(text, lineStart, block.source, this.settings));
			if (key !== block.key) await this.renderBlock(block, text, lineStart);
		}
	}

	/**
	 * Live Preview : un clic sur une ligne du bloc rendu place le curseur sur la
	 * ligne correspondante, ce qui affiche le code du bloc (sans passer par le
	 * bouton « </> »). En mode lecture, rien ne change.
	 */
	private editBlockAt(el: HTMLElement, ctx: MarkdownPostProcessorContext, e: MouseEvent): void {
		const view = this.app.workspace.getLeavesOfType("markdown")
			.map((leaf) => leaf.view)
			.find((v): v is MarkdownView => v instanceof MarkdownView && v.containerEl.contains(el));
		if (!view || view.getMode() !== "source") return;
		const info = ctx.getSectionInfo(el);
		if (!info) return;
		const row = (e.target as HTMLElement | null)?.closest("[data-line]");
		const index = row ? Number(row.getAttribute("data-line")) : 0;
		const line = Math.min(info.lineStart + 1 + index, Math.max(info.lineEnd - 1, info.lineStart + 1));
		e.preventDefault();
		view.editor.setCursor({ line, ch: cursorColumn(view.editor.getLine(line), this.settings) });
		view.editor.focus();
	}

	async saveSettings() {
		await this.saveData(this.settings);
		// Éditeurs : nouvelle instance de l'extension dans le même tableau
		this.editorExtensions.length = 0;
		this.editorExtensions.push(buildExtension(() => this.settings));
		this.app.workspace.updateOptions();
		// Mode lecture
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof MarkdownView) leaf.view.previewMode.rerender(true);
		});
	}
}

interface RenderedBlock {
	el: HTMLElement;
	source: string;
	ctx: MarkdownPostProcessorContext;
	/** Empreinte des variables utilisées au dernier dessin. */
	key: string;
}

class CalculInlineSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: CalculInlinePlugin) { super(app, plugin); }

	// Obsidian ≥ 1.13 : réglages déclaratifs (visibles dans la recherche des réglages).
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{ name: t("set.precision.name"), desc: t("set.precision.desc"),
				control: { type: "slider", key: "precision", min: 1, max: 15, step: 1 } },
			{ name: t("set.reading.name"), desc: t("set.reading.desc"), control: { type: "toggle", key: "showInReading" } },
			{ name: t("set.graphs.name"), desc: t("set.graphs.desc"), control: { type: "toggle", key: "graphsUnderFunctions" } },
			{ name: t("set.comma.name"), desc: t("set.comma.desc"), control: { type: "toggle", key: "decimalComma" } },
		];
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof CalcSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		Object.assign(this.plugin.settings, { [key]: value });
		await this.plugin.saveSettings();
	}

	// Obsidian < 1.13 : rendu classique.
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const save = () => this.plugin.saveSettings();

		new Setting(containerEl)
			.setName(t("set.precision.name"))
			.setDesc(t("set.precision.desc"))
			.addSlider((c) => c.setLimits(1, 15, 1).setValue(s.precision)
				.onChange(async (v) => { s.precision = v; await save(); }));

		new Setting(containerEl)
			.setName(t("set.reading.name"))
			.setDesc(t("set.reading.desc"))
			.addToggle((c) => c.setValue(s.showInReading)
				.onChange(async (v) => { s.showInReading = v; await save(); }));

		new Setting(containerEl)
			.setName(t("set.graphs.name"))
			.setDesc(t("set.graphs.desc"))
			.addToggle((c) => c.setValue(s.graphsUnderFunctions)
				.onChange(async (v) => { s.graphsUnderFunctions = v; await save(); }));

		new Setting(containerEl)
			.setName(t("set.comma.name"))
			.setDesc(t("set.comma.desc"))
			.addToggle((c) => c.setValue(s.decimalComma)
				.onChange(async (v) => { s.decimalComma = v; await save(); }));

		new Setting(containerEl)
			.setName(t("set.blockResults.name"))
			.setDesc(t("set.blockResults.desc"))
			.addToggle((c) => c.setValue(s.writeBlockResults)
				.onChange(async (v) => { s.writeBlockResults = v; await save(); }));
	}
}
