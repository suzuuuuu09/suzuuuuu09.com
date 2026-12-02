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
const DANGEROUS_URI_REGEX = /^(?:\s|[\u0000-\u0020])*(?:javascript|vbscript):/i;
const DANGEROUS_BLOCK_REGEX =
	/<(script|iframe|object|embed)\b[\s\S]*?(?:<\/\1\s*>|$)/gi;
const DANGLING_BLOCK_CLOSE_REGEX =
	/<\/(?:script|iframe|object|embed)\b[^>]*>/gi;
const TAG_WITH_ATTRS_REGEX = /<([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>/g;
const EVENT_HANDLER_ATTR_REGEX =
	/\s+on[a-z]+\s*(?:=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/gi;
const DANGEROUS_URL_ATTR_REGEX =
	/\s+(href|src|xlink:href)\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|(?:javascript|vbscript):[^\s>]+)/gi;

function sanitizeRawHtml(raw: string): string {
	let sanitized = raw;
	let previous = "";
	while (sanitized !== previous) {
		previous = sanitized;
		sanitized = sanitized
			.replace(DANGEROUS_BLOCK_REGEX, "")
			.replace(DANGLING_BLOCK_CLOSE_REGEX, "");
	}

	return sanitized.replace(
		TAG_WITH_ATTRS_REGEX,
		(_full, tagName: string, attrs: string) => {
			if (UNSAFE_TAGS.has(tagName.toLowerCase())) return "";
			const cleanedAttrs = attrs
				.replace(EVENT_HANDLER_ATTR_REGEX, "")
				.replace(DANGEROUS_URL_ATTR_REGEX, "");
			return `<${tagName}${cleanedAttrs}>`;
		},
	);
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
				(lower === "href" || lower === "src" || lower === "xlink:href") &&
				typeof value === "string" &&
				DANGEROUS_URI_REGEX.test(value)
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
 * zero external fetches, zero `<script>` / `<iframe>` / `on*` execution,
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
