import type { Element, ElementContent, Root } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

type CaptionType = "image" | "video" | "table";

type Caption = {
	type: CaptionType;
	text: string;
};

type ParentLike = {
	readonly type: string;
	readonly tagName?: string;
	readonly children: readonly unknown[];
};

type NodeLike = {
	readonly type: string;
	readonly tagName?: string;
	readonly value?: string;
};

const captionRegex = /^\[!(image|video|table)\]\s*(.+)$/;

function isNodeLike(node: unknown): node is NodeLike {
	return typeof node === "object" && node !== null && "type" in node;
}

function isWhitespace(node: unknown): boolean {
	return isNodeLike(node) && node.type === "text" && !node.value?.trim();
}

function startsOnNextLine(node: unknown): boolean {
	if (!isNodeLike(node) || node.type !== "text") return false;
	const firstNonWhitespace = node.value?.search(/\S/) ?? -1;
	return (
		firstNonWhitespace === -1 ||
		node.value?.slice(0, firstNonWhitespace).includes("\n") === true
	);
}

function endsOnPreviousLine(node: unknown): boolean {
	if (!isNodeLike(node)) return true;
	if (node.type !== "text") return node.tagName === "br";
	return isWhitespace(node) || node.value?.endsWith("\n") === true;
}

function isStandalone(
	parent: ParentLike | undefined,
	index: number | undefined,
): boolean {
	if (
		parent?.type !== "element" ||
		parent.tagName !== "p" ||
		index === undefined
	) {
		return false;
	}
	if (!endsOnPreviousLine(parent.children[index - 1])) return false;

	let nextLine = false;
	return parent.children.slice(index + 1).every((child) => {
		if (nextLine) return true;
		if (isWhitespace(child)) {
			if (isNodeLike(child) && child.value?.includes("\n")) {
				nextLine = true;
			}
			return true;
		}
		if (startsOnNextLine(child)) {
			nextLine = true;
			return true;
		}
		if (isNodeLike(child) && child.tagName === "br") {
			nextLine = true;
			return true;
		}
		return false;
	});
}

function parseCaption(node: Readonly<Element>): Caption | undefined {
	if (node.tagName !== "em" || node.children.length !== 1) return;

	const child = node.children[0];
	if (!child || child.type !== "text") return;

	const match = captionRegex.exec(child.value.trim());
	if (!match) return;

	return {
		type: match[1] as CaptionType,
		text: (match[2] ?? "").trim(),
	};
}

function createCaptionIcon(type: CaptionType): Element {
	const commonSvgProps = {
		xmlns: "http://www.w3.org/2000/svg",
		viewBox: "0 0 24 24",
	};

	if (type === "image") {
		return {
			type: "element",
			tagName: "svg",
			properties: { ...commonSvgProps, fill: "currentColor" },
			children: [
				{
					type: "element",
					tagName: "path",
					properties: {
						d: "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM5 19v-4l3.5-4.5L12 15l4.5-6L19 11v8H5z",
					},
					children: [],
				},
			],
		};
	}

	if (type === "video") {
		return {
			type: "element",
			tagName: "svg",
			properties: { width: "24", height: "24", ...commonSvgProps },
			children: [
				{
					type: "element",
					tagName: "path",
					properties: {
						fill: "currentColor",
						d: "m18 4l2 4h-3l-2-4h-2l2 4h-3l-2-4H8l2 4H7L5 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4z",
					},
					children: [],
				},
			],
		};
	}

	return {
		type: "element",
		tagName: "svg",
		properties: { ...commonSvgProps, fill: "currentColor" },
		children: [
			{
				type: "element",
				tagName: "path",
				properties: {
					d: "M4 3h16a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2m0 4v3h4V7zm6 0v3h4V7zm10 3V7h-4v3zM4 12v3h4v-3zm0 8h4v-3H4zm6-8v3h4v-3zm0 8h4v-3h-4zm10 0v-3h-4v3zm0-8h-4v3h4z",
				},
				children: [],
			},
		],
	};
}

function createCaptionFigureNode({ type, text }: Caption): Element {
	return {
		type: "element",
		tagName: "figure",
		properties: { className: ["caption-figure"] },
		children: [
			{
				type: "element",
				tagName: "figcaption",
				properties: { className: [`caption caption-${type}`] },
				children: [
					createCaptionIcon(type),
					{
						type: "element",
						tagName: "span",
						properties: {},
						children: [{ type: "text", value: text }],
					},
				],
			},
		],
	};
}

function trimTrailingBoundary(nodes: ElementContent[]): ElementContent[] {
	const result = [...nodes];
	while (result.length > 0) {
		const last = result.at(-1);
		if (!last) break;
		if (last.type === "element" && last.tagName === "br") {
			result.pop();
			continue;
		}
		if (last.type === "text") {
			const trimmed = last.value.replace(/[ \t]*\r?\n[ \t]*$/, "");
			if (trimmed === "") {
				result.pop();
				continue;
			}
			if (trimmed !== last.value) {
				result[result.length - 1] = { ...last, value: trimmed };
			}
		}
		break;
	}
	return result;
}

function trimLeadingBoundary(node: ElementContent): ElementContent | null {
	if (node.type === "element" && node.tagName === "br") return null;
	if (node.type === "text") {
		const trimmed = node.value.replace(/^[ \t]*\r?\n[ \t]*/, "");
		if (trimmed === "" && !node.value.trim()) return null;
		return trimmed === node.value ? node : { ...node, value: trimmed };
	}
	return node;
}

function buildParagraphReplacements(node: Element): Element[] | null {
	const captionByIndex = new Map<number, Caption>();
	for (let i = 0; i < node.children.length; i++) {
		const child = node.children[i];
		if (!child || child.type !== "element") continue;
		if (!isStandalone(node, i)) continue;
		const parsed = parseCaption(child);
		if (parsed) captionByIndex.set(i, parsed);
	}

	if (captionByIndex.size === 0) return null;

	const replacements: Element[] = [];
	let buffer: ElementContent[] = [];
	let afterCaption = false;

	const flushBuffer = () => {
		const cleaned = trimTrailingBoundary(buffer);
		buffer = [];
		if (cleaned.length === 0 || cleaned.every((item) => isWhitespace(item))) {
			return;
		}
		replacements.push({
			type: "element",
			tagName: "p",
			properties: { ...node.properties },
			children: cleaned,
		});
	};

	for (let i = 0; i < node.children.length; i++) {
		const caption = captionByIndex.get(i);
		if (caption) {
			flushBuffer();
			replacements.push(createCaptionFigureNode(caption));
			afterCaption = true;
			continue;
		}

		const child = node.children[i];
		if (!child) continue;
		if (afterCaption) {
			const trimmed = trimLeadingBoundary(child);
			if (!trimmed) continue;
			afterCaption = false;
			buffer.push(trimmed);
			continue;
		}
		buffer.push(child);
	}

	flushBuffer();
	return replacements;
}

export const unifiedCaption: Plugin<[], Root> = () => (tree) => {
	visit(tree, "element", (node, index, parent) => {
		if (node.tagName !== "p" || !parent || typeof index !== "number") {
			return;
		}

		const replacements = buildParagraphReplacements(node);
		if (!replacements) return;

		parent.children.splice(index, 1, ...replacements);
		return index + replacements.length;
	});
};
