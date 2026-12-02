import remarkCallout from "@r4ai/remark-callout";
import type { Element, Root as HastRoot } from "hast";
import rehypeStringify from "rehype-stringify";
import remarkFileTree from "remark-file-tree";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import type { Plugin } from "unified";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import type { AssetUrlResolver } from "../assets/index.js";
import {
	createUnifiedEmbedLinks,
	createUnifiedExternalLinks,
	createUnifiedWikiLinks,
	remarkObsidian,
	satteriHeadingLinks,
	unifiedCaption,
	unifiedSatteriKatex,
} from "../markdown/index.js";

export interface BrowserPreviewOptions {
	assetBaseUrl?: string;
	resolveAssetUrl?: AssetUrlResolver;
}

export interface BrowserPreviewResult {
	html: string;
	hasMath: boolean;
}

const UNSAFE_TAGS = new Set(["script", "iframe", "object", "embed"]);
const URI_ATTRS = new Set([
	"href",
	"src",
	"xlink:href",
	"formaction",
	"action",
	"srcset",
]);
const DANGEROUS_BLOCK_REGEX =
	/<(script|iframe|object|embed)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const DANGLING_BLOCK_CLOSE_REGEX =
	/<\/(?:script|iframe|object|embed)\b[^>]*>/gi;

function decodeHtmlEntities(value: string): string {
	return value
		.replace(/&#(\d+);?/g, (_match, dec: string) => {
			const code = Number.parseInt(dec, 10);
			return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: "";
		})
		.replace(/&#x([0-9a-f]+);?/gi, (_match, hex: string) => {
			const code = Number.parseInt(hex, 16);
			return Number.isFinite(code) && code >= 0 && code <= 0x10ffff
				? String.fromCodePoint(code)
				: "";
		})
		.replaceAll(/&colon;/gi, ":")
		.replaceAll(/&tab;/gi, "\t")
		.replaceAll(/&newline;/gi, "\n");
}

function isDangerousUri(rawValue: string): boolean {
	const decoded = decodeHtmlEntities(rawValue);
	const stripped = decoded.replace(
		/[\u0000-\u0020\u007f]+|%(?:0[0-9a-f]|1[0-9a-f]|20|7f)/gi,
		"",
	);
	return /^(?:javascript|vbscript):|^data:(?!image\/(?:png|jpeg|gif|webp|avif)\b)/i.test(
		stripped,
	);
}

function findTagEnd(html: string, start: number): number {
	let quote: '"' | "'" | null = null;
	for (let i = start; i < html.length; i++) {
		const ch = html[i]!;
		if (quote) {
			if (ch === quote) quote = null;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === ">") {
			return i;
		}
	}
	return -1;
}

function sanitizeTagAttributes(rawAttrs: string): {
	attrs: string;
	selfClosing: boolean;
} {
	const kept: string[] = [];
	let selfClosing = false;
	let i = 0;

	while (i < rawAttrs.length) {
		while (i < rawAttrs.length && /[\s/]/.test(rawAttrs[i]!)) {
			if (rawAttrs[i] === "/") {
				const rest = rawAttrs.slice(i + 1).trim();
				if (rest === "") {
					selfClosing = true;
					i = rawAttrs.length;
					break;
				}
			}
			i++;
		}
		if (i >= rawAttrs.length) break;

		const nameStart = i;
		while (i < rawAttrs.length && !/[\s=/>]/.test(rawAttrs[i]!)) i++;
		const name = rawAttrs.slice(nameStart, i);
		if (!name) {
			i++;
			continue;
		}

		let j = i;
		while (j < rawAttrs.length && /\s/.test(rawAttrs[j]!)) j++;

		let hasValue = false;
		let rawToken = name;
		let attrValue = "";

		if (rawAttrs[j] === "=") {
			hasValue = true;
			j++;
			while (j < rawAttrs.length && /\s/.test(rawAttrs[j]!)) j++;
			const quoteChar = rawAttrs[j];
			if (quoteChar === '"' || quoteChar === "'") {
				const valStart = j + 1;
				const valEnd = rawAttrs.indexOf(quoteChar, valStart);
				if (valEnd === -1) {
					attrValue = rawAttrs.slice(valStart);
					j = rawAttrs.length;
				} else {
					attrValue = rawAttrs.slice(valStart, valEnd);
					j = valEnd + 1;
				}
				rawToken = `${name}=${quoteChar}${attrValue}${quoteChar}`;
			} else {
				const valStart = j;
				while (j < rawAttrs.length && !/[\s>]/.test(rawAttrs[j]!)) j++;
				attrValue = rawAttrs.slice(valStart, j);
				rawToken = `${name}=${attrValue}`;
			}
			i = j;
		}

		const lowerName = name.toLowerCase();
		if (lowerName.startsWith("on")) continue;
		if (hasValue && URI_ATTRS.has(lowerName) && isDangerousUri(attrValue)) {
			continue;
		}
		kept.push(rawToken);
	}

	return {
		attrs: kept.length > 0 ? ` ${kept.join(" ")}` : "",
		selfClosing,
	};
}

function sanitizeRawHtml(raw: string): string {
	let sanitized = raw;
	let previous = "";
	while (sanitized !== previous) {
		previous = sanitized;
		sanitized = sanitized
			.replace(DANGEROUS_BLOCK_REGEX, "")
			.replace(DANGLING_BLOCK_CLOSE_REGEX, "");
	}

	let out = "";
	let cursor = 0;

	while (cursor < sanitized.length) {
		const openIndex = sanitized.indexOf("<", cursor);
		if (openIndex === -1) {
			out += sanitized.slice(cursor);
			break;
		}

		out += sanitized.slice(cursor, openIndex);
		const tagBody = sanitized.slice(openIndex + 1);

		if (tagBody.startsWith("!--") || tagBody.startsWith("!")) {
			const end = sanitized.indexOf(">", openIndex + 1);
			if (end === -1) break;
			out += sanitized.slice(openIndex, end + 1);
			cursor = end + 1;
			continue;
		}

		const tagEnd = findTagEnd(sanitized, openIndex + 1);
		if (tagEnd === -1) break;

		const inner = sanitized.slice(openIndex + 1, tagEnd);
		const tagMatch = /^(\/?)([a-zA-Z][a-zA-Z0-9:-]*)([\s\S]*)$/.exec(inner);
		if (!tagMatch) {
			out += "<";
			cursor = openIndex + 1;
			continue;
		}

		const [, closingSlash, tagName = "", rawRest = ""] = tagMatch;
		if (UNSAFE_TAGS.has(tagName.toLowerCase())) {
			cursor = tagEnd + 1;
			continue;
		}

		if (closingSlash) {
			out += `</${tagName}>`;
		} else {
			const { attrs, selfClosing } = sanitizeTagAttributes(rawRest);
			out += `<${tagName}${attrs}${selfClosing ? " /" : ""}>`;
		}
		cursor = tagEnd + 1;
	}

	return out;
}

function isMermaidPre(node: Element): boolean {
	if (node.tagName !== "pre") return false;
	const first = node.children[0];
	if (!first || first.type !== "element" || first.tagName !== "code") {
		return false;
	}
	const classNames = first.properties.className;
	return (
		Array.isArray(classNames) &&
		classNames.some((cls) => cls === "language-mermaid")
	);
}

const rehypePreviewSafe: Plugin<[], HastRoot> = () => (tree) => {
	visit(tree, (node, index, parent) => {
		if (node.type === "raw") {
			node.value = sanitizeRawHtml(node.value);
			return;
		}

		if (node.type !== "element") return;

		if (
			UNSAFE_TAGS.has(node.tagName.toLowerCase()) &&
			parent &&
			typeof index === "number"
		) {
			parent.children.splice(index, 1);
			return index;
		}

		for (const key of Object.keys(node.properties)) {
			const lower = key.toLowerCase();
			if (lower.startsWith("on")) {
				delete node.properties[key];
				continue;
			}
			const value = node.properties[key];
			if (
				URI_ATTRS.has(lower) &&
				typeof value === "string" &&
				isDangerousUri(value)
			) {
				delete node.properties[key];
			}
		}

		if (isMermaidPre(node)) {
			node.properties.dataPreviewFallback = "mermaid";
		}

		return undefined;
	});
};

/**
 * Renders portfolio Markdown in a browser/Worker-safe preview mode:
 * zero external fetches, zero `<script>` / `<iframe>` / `on*` / dangerous URI execution,
 * and Phase 1 fallback markup for Mermaid and code blocks.
 */
export async function renderPreviewHtml(
	markdown: string,
	options: BrowserPreviewOptions = {},
): Promise<BrowserPreviewResult> {
	const processor = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkObsidian)
		.use(remarkMath)
		.use(unifiedSatteriKatex)
		.use(
			createUnifiedWikiLinks({
				baseUrl: options.assetBaseUrl,
				resolveAssetUrl: options.resolveAssetUrl,
			}),
		)
		.use(remarkCallout)
		.use(createUnifiedEmbedLinks({ safePreview: true }))
		.use(remarkFileTree, { iconThemeMode: "dark" })
		.use(remarkRehype, {
			allowDangerousHtml: true,
			footnoteLabelTagName: "h2",
			footnoteLabel: "脚注",
		})
		.use(unifiedCaption as unknown as Plugin<[], HastRoot>)
		.use(satteriHeadingLinks as unknown as Plugin<[], HastRoot>)
		.use(
			createUnifiedExternalLinks({
				target: "_blank",
				rel: ["nofollow", "noopener", "noreferrer"],
				properties: (node) => {
					const classNames = Array.isArray(node.properties.className)
						? node.properties.className
						: node.properties.className
							? [node.properties.className]
							: [];

					return { className: [...classNames, "external-link"] };
				},
			}) as unknown as Plugin<[], HastRoot>,
		)
		.use(rehypePreviewSafe)
		.use(rehypeStringify, { allowDangerousHtml: true });

	const html = String(await processor.process(markdown));
	const hasMath =
		html.includes('class="katex"') || html.includes('class="katex-error"');

	return { html, hasMath };
}
