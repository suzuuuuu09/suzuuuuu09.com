import katex from "katex";
import type { Html, Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { escapeHtml } from "./embed-links/templates.js";

const DEFAULT_ERROR_COLOR = "#cc0000";

function renderMathNode(value: string, displayMode: boolean): Html {
	try {
		return {
			type: "html",
			value: katex.renderToString(value, {
				displayMode,
				throwOnError: true,
			}),
		};
	} catch (error) {
		return {
			type: "html",
			value: `<span class="katex-error" title="${escapeHtml(String(error))}" style="color:${DEFAULT_ERROR_COLOR}">${escapeHtml(value)}</span>`,
		};
	}
}

export const unifiedSatteriKatex: Plugin<[], Root> = () => (tree) => {
	visit(tree, "inlineMath", (node, index, parent) => {
		if (index === undefined || !parent) return;
		const mathNode = node as unknown as { value: string };
		parent.children[index] = renderMathNode(mathNode.value, false);
		return index;
	});

	visit(tree, "math", (node, index, parent) => {
		if (index === undefined || !parent) return;
		const mathNode = node as unknown as { value: string };
		parent.children[index] = renderMathNode(mathNode.value, true);
		return index;
	});
};
