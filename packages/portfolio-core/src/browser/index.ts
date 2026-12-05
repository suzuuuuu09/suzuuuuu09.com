import remarkCallout from "@r4ai/remark-callout";
import type { Element, ElementContent, Root as HastRoot } from "hast";
import { raw } from "hast-util-raw";
import katex from "katex";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, {
	defaultSchema,
	type Options as SanitizeSchema,
} from "rehype-sanitize";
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
	headingLinks,
	remarkObsidian,
	unifiedCaption,
} from "../markdown/index.js";

/**
 * Options for browser/Worker preview rendering.
 * Callers must explicitly pass `resolveAssetUrl` or a non-empty `assetBaseUrl` so
 * draft previews resolve to an authenticated draft proxy instead of falling back to public R2.
 */
export type BrowserPreviewOptions =
	| { resolveAssetUrl: AssetUrlResolver; assetBaseUrl?: string }
	| { assetBaseUrl: string; resolveAssetUrl?: AssetUrlResolver };

export interface BrowserPreviewResult {
	html: string;
	hasMath: boolean;
}

const DEFAULT_KATEX_ERROR_COLOR = "#cc0000";

const FORBIDDEN_TAG_NAMES = new Set([
	"form",
	"button",
	"textarea",
	"title",
	"style",
	"script",
	"noscript",
	"template",
	"iframe",
	"object",
	"embed",
	"base",
	"link",
	"meta",
	"xmp",
	"noembed",
	"noframes",
	"plaintext",
	"animate",
	"animateMotion",
	"animatemotion",
	"animateTransform",
	"animatetransform",
	"set",
	"foreignObject",
	"foreignobject",
	"use",
	"image",
	"feImage",
	"feimage",
]);

const previewSanitizeSchema: SanitizeSchema = {
	...defaultSchema,
	allowComments: false,
	allowDoctypes: false,
	strip: Array.from(
		new Set([
			...(defaultSchema.strip ?? []),
			"script",
			"style",
			"noscript",
			"template",
			"iframe",
			"object",
			"embed",
			"textarea",
			"title",
			"xmp",
			"noembed",
			"noframes",
			"plaintext",
		]),
	),
	clobber: ["name"],
	clobberPrefix: "",
	tagNames: Array.from(
		new Set([
			...(defaultSchema.tagNames ?? []),
			"abbr",
			"mark",
			"video",
			"figcaption",
			"figure",
			"section",
			"svg",
			"path",
			"details",
			"summary",
		]),
	).filter((tag) => !FORBIDDEN_TAG_NAMES.has(tag)),
	attributes: {
		"*": [
			"className",
			"ariaHidden",
			"ariaLabel",
			"ariaDescribedBy",
			"ariaLabelledBy",
			"dataCallout",
			"dataCalloutType",
			"dataCalloutTitle",
			"dataCalloutBody",
			"dataPreviewEmbed",
			"dataPreviewFallback",
			"dataFootnotes",
			"dataFootnoteRef",
			"dataFootnoteBackref",
			"dataDepth",
			"dataZoomable",
			"hidden",
			"lang",
			"dir",
			["id", /^(?:user-content-fn(?:ref)?-[\w-]+|footnote-label)$/],
		],
		a: ["href", "title", "target", "rel"],
		abbr: ["title"],
		blockquote: ["cite"],
		code: [["className", /^language-./, "math-inline", "math-display"]],
		del: ["cite"],
		div: [["style", /^--tree-depth:\s*\d+;?$/]],
		img: [
			"src",
			"alt",
			"title",
			"width",
			"height",
			"loading",
			"decoding",
			"sizes",
			["style", /^max-width:\s*100%;\s*height:\s*auto;?$/],
		],
		input: [["type", "checkbox"], "checked", "disabled"],
		ins: ["cite"],
		ol: ["start", "reversed", "type"],
		q: ["cite"],
		span: [
			[
				"style",
				/^--tree-icon-light:\s*#[0-9a-fA-F]{3,8};\s*--tree-icon-dark:\s*#[0-9a-fA-F]{3,8};?$/,
			],
		],
		details: ["open"],
		svg: [
			"viewBox",
			"width",
			"height",
			"fill",
			"stroke",
			"strokeWidth",
			"xmlns",
		],
		path: [
			"d",
			"fill",
			"stroke",
			"strokeWidth",
			"strokeLineCap",
			"strokeLineJoin",
			"strokeMiterLimit",
		],
		th: ["align", "colSpan", "rowSpan", "scope"],
		td: ["align", "colSpan", "rowSpan", "scope"],
		video: [
			"src",
			"controls",
			"width",
			"height",
			"alt",
			"poster",
			"playsInline",
			"muted",
			"loop",
			"preload",
		],
	},
	protocols: {
		href: ["http", "https", "mailto"],
		src: ["http", "https"],
		cite: ["http", "https"],
		poster: ["http", "https"],
	},
};

function extractText(node: Element | ElementContent): string {
	if (node.type === "text") return node.value;
	if ("children" in node) {
		return node.children.map(extractText).join("");
	}
	return "";
}

function hasClass(node: Element, targetClass: string): boolean {
	const classNames = node.properties.className;
	return Array.isArray(classNames) && classNames.includes(targetClass);
}

function getDisplayMathCode(node: Element): Element | null {
	if (node.tagName !== "pre") return null;
	const nonWhitespace = node.children.filter(
		(child) => !(child.type === "text" && child.value.trim() === ""),
	);
	if (nonWhitespace.length !== 1) return null;
	const only = nonWhitespace[0];
	if (
		!only ||
		only.type !== "element" ||
		only.tagName !== "code" ||
		!hasClass(only, "math-display")
	) {
		return null;
	}
	return only;
}

function renderKatexHastNodes(
	mathText: string,
	displayMode: boolean,
): ElementContent[] {
	try {
		const rendered = katex.renderToString(mathText, {
			displayMode,
			throwOnError: true,
			trust: false,
		});
		const parsed = raw({
			type: "root",
			children: [{ type: "raw", value: rendered }],
		} as unknown as HastRoot) as HastRoot;
		return parsed.children.filter(
			(child): child is ElementContent => child.type !== "doctype",
		);
	} catch (error) {
		return [
			{
				type: "element",
				tagName: "span",
				properties: {
					className: ["katex-error"],
					title: String(error),
					style: `color:${DEFAULT_KATEX_ERROR_COLOR}`,
				},
				children: [{ type: "text", value: mathText }],
			},
		];
	}
}

function createPreviewKatexPlugin(onMath: () => void): Plugin<[], HastRoot> {
	return () => (tree) => {
		visit(tree, "element", (node, index, parent) => {
			if (!parent || typeof index !== "number") return;

			const displayCode = getDisplayMathCode(node);
			if (displayCode) {
				onMath();
				const replacement = renderKatexHastNodes(
					extractText(displayCode),
					true,
				);
				parent.children.splice(index, 1, ...replacement);
				return index + replacement.length;
			}

			if (node.tagName === "code" && hasClass(node, "math-inline")) {
				onMath();
				const replacement = renderKatexHastNodes(extractText(node), false);
				parent.children.splice(index, 1, ...replacement);
				return index + replacement.length;
			}

			return undefined;
		});
	};
}

function isMermaidPre(node: Element): boolean {
	if (node.tagName !== "pre") return false;
	const first = node.children[0];
	if (!first || first.type !== "element" || first.tagName !== "code") {
		return false;
	}
	return hasClass(first, "language-mermaid");
}

const rehypeMarkMermaidFallback: Plugin<[], HastRoot> = () => (tree) => {
	visit(tree, "element", (node) => {
		if (isMermaidPre(node)) {
			node.properties.dataPreviewFallback = "mermaid";
		}
	});
};

const MEDIA_TAG_NAMES = new Set(["img", "video", "source"]);

function createApprovedMediaUrlChecker(options: {
	hasBaseUrl: boolean;
	trimmedBaseUrl: string;
	approvedMediaUrls: ReadonlySet<string>;
}): (rawValue: string) => boolean {
	const { hasBaseUrl, trimmedBaseUrl, approvedMediaUrls } = options;
	const isHttpBase = /^https?:\/\//i.test(trimmedBaseUrl);
	let parsedHttpBase: URL | null = null;
	let parsedHttpBasePath = "";
	let parsedRelativeBasePath = "";
	let relativeBaseValid = false;

	if (hasBaseUrl) {
		if (isHttpBase) {
			try {
				const parsed = new URL(trimmedBaseUrl);
				if (parsed.username === "" && parsed.password === "") {
					parsedHttpBase = parsed;
					parsedHttpBasePath = parsed.pathname.replace(/\/+$/, "");
				}
			} catch {
				parsedHttpBase = null;
			}
		} else if (
			!/^(?:\/\/|\\)/.test(trimmedBaseUrl) &&
			!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmedBaseUrl)
		) {
			try {
				const sentinel = new URL(trimmedBaseUrl, "https://preview.invalid/");
				if (sentinel.origin === "https://preview.invalid") {
					parsedRelativeBasePath = sentinel.pathname.replace(/\/+$/, "");
					relativeBaseValid = true;
				}
			} catch {
				relativeBaseValid = false;
			}
		}
	}

	const matchesBasePath = (candidatePath: string, basePath: string) =>
		basePath === ""
			? candidatePath.startsWith("/")
			: candidatePath === basePath || candidatePath.startsWith(`${basePath}/`);

	return (rawValue: string) => {
		const trimmed = rawValue.trim();
		if (!trimmed) return false;
		if (approvedMediaUrls.has(trimmed)) return true;
		if (!hasBaseUrl) return false;
		if (/^(?:\/\/|\\)/.test(trimmed)) return false;

		if (isHttpBase) {
			if (!parsedHttpBase) return false;
			try {
				const candidate = new URL(trimmed);
				return (
					candidate.protocol === parsedHttpBase.protocol &&
					candidate.origin === parsedHttpBase.origin &&
					candidate.username === "" &&
					candidate.password === "" &&
					matchesBasePath(candidate.pathname, parsedHttpBasePath)
				);
			} catch {
				return false;
			}
		}

		if (!relativeBaseValid || /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
			return false;
		}

		try {
			const candidate = new URL(trimmed, "https://preview.invalid/");
			return (
				candidate.origin === "https://preview.invalid" &&
				matchesBasePath(candidate.pathname, parsedRelativeBasePath)
			);
		} catch {
			return false;
		}
	};
}

function createRestrictPreviewMediaPlugin(
	isApprovedMediaUrl: (rawValue: string) => boolean,
): Plugin<[], HastRoot> {
	return () => (tree) => {
		visit(tree, "element", (node) => {
			if (!MEDIA_TAG_NAMES.has(node.tagName)) return;

			for (const attr of ["src", "poster"] as const) {
				const value = node.properties[attr];
				if (typeof value === "string" && !isApprovedMediaUrl(value)) {
					delete node.properties[attr];
				}
			}
			delete node.properties.srcSet;
		});
	};
}

/**
 * Renders portfolio Markdown in a browser/Worker-safe preview mode:
 * zero external fetches (including stripping remote media URLs outside the injected
 * `resolveAssetUrl` / `assetBaseUrl`), HTML5 parser + strict allowlist sanitization
 * via `rehype-raw` + `rehype-sanitize`, and Phase 1 fallback markup for Mermaid and code blocks.
 */
export async function renderPreviewHtml(
	markdown: string,
	options: BrowserPreviewOptions,
): Promise<BrowserPreviewResult> {
	const trimmedBaseUrl =
		typeof options?.assetBaseUrl === "string"
			? options.assetBaseUrl.trim()
			: "";
	const hasBaseUrl = trimmedBaseUrl !== "";
	if (!options?.resolveAssetUrl && !hasBaseUrl) {
		throw new Error(
			"renderPreviewHtml requires options.resolveAssetUrl or a non-empty options.assetBaseUrl",
		);
	}

	const approvedMediaUrls = new Set<string>();
	const wrappedResolveAssetUrl: AssetUrlResolver | undefined =
		options.resolveAssetUrl
			? (assetKey) => {
					const resolved = options.resolveAssetUrl!(assetKey);
					if (typeof resolved === "string" && resolved.trim() !== "") {
						approvedMediaUrls.add(resolved.trim());
					}
					return resolved;
				}
			: undefined;

	const isApprovedMediaUrl = createApprovedMediaUrlChecker({
		hasBaseUrl,
		trimmedBaseUrl,
		approvedMediaUrls,
	});

	let hasMath = false;

	const processor = unified()
		.use(remarkParse)
		.use(remarkGfm)
		.use(remarkObsidian)
		.use(remarkMath)
		.use(
			createUnifiedWikiLinks({
				baseUrl: options.assetBaseUrl,
				resolveAssetUrl: wrappedResolveAssetUrl,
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
		.use(rehypeRaw)
		.use(rehypeSanitize, previewSanitizeSchema)
		.use(createRestrictPreviewMediaPlugin(isApprovedMediaUrl))
		.use(
			createPreviewKatexPlugin(() => {
				hasMath = true;
			}),
		)
		.use(unifiedCaption as unknown as Plugin<[], HastRoot>)
		.use(headingLinks as unknown as Plugin<[], HastRoot>)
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
		.use(rehypeMarkMermaidFallback)
		.use(rehypeStringify);

	const html = String(await processor.process(markdown));

	return { html, hasMath };
}
