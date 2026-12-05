import type { Html, Link, PhrasingContent, Root, Text } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import {
	type AssetUrlOptions,
	resolveMediaUrl,
	VIDEO_EXTENSION_REGEX,
} from "../assets/index.js";
import { escapeHtml } from "./embed-links/templates.js";

const wikiLinkRegex = /(!)?\[\[(.*?)(?:\|(.*?))?\]\]/g;
const schemeRegex = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
// biome-ignore lint/suspicious/noControlCharactersInRegex: reject ASCII control characters in URLs
const controlCharRegex = /[\u0000-\u001f\u007f]/;
const SENTINEL_ORIGIN = "https://wiki.invalid";

export type WikiLinksOptions = Omit<AssetUrlOptions, "mediaKind">;

export function isSafeWikiUrl(rawUrl: string): boolean {
	if (controlCharRegex.test(rawUrl)) return false;

	const trimmed = rawUrl.trim();
	if (!trimmed) return false;
	if (/^[\\/]{2}/.test(trimmed) || trimmed.startsWith("\\")) return false;

	try {
		// Intentionally reject any non-HTTP(S) `scheme:` prefix (including colon-containing
		// page names such as `Rust: Ownership`) because browsers interpret `<a href="name:...">`
		// as a custom URI scheme; those targets safely fall back to plain text below.
		if (schemeRegex.test(trimmed)) {
			const parsed = new URL(trimmed);
			return parsed.protocol === "http:" || parsed.protocol === "https:";
		}

		const resolved = new URL(trimmed, `${SENTINEL_ORIGIN}/`);
		return (
			resolved.origin === SENTINEL_ORIGIN &&
			(resolved.protocol === "http:" || resolved.protocol === "https:")
		);
	} catch {
		return false;
	}
}

function parseDimensions(value?: string): string {
	if (!value) return "";

	const dimensions = value.trim().match(/^(\d+)(?:x(\d+))?$/i);
	if (!dimensions) return "";

	const [, width, height] = dimensions;
	return height ? ` width="${width}" height="${height}"` : ` width="${width}"`;
}

function text(value: string): Text {
	return { type: "text", value };
}

function mediaNode(
	path: string,
	resolvedUrl: string,
	dimensionValue?: string,
): Html {
	const safePath = escapeHtml(path);
	const safeUrl = escapeHtml(resolvedUrl);
	const dimensions = parseDimensions(dimensionValue);

	if (VIDEO_EXTENSION_REGEX.test(path)) {
		return {
			type: "html",
			value: `<video src="${safeUrl}" controls${dimensions || ' width="100%"'} alt="${safePath}"></video>`,
		};
	}

	return {
		type: "html",
		value: `<img src="${safeUrl}" alt="${safePath}" loading="lazy" decoding="async"${dimensions} sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 800px" style="max-width: 100%; height: auto;" data-zoomable />`,
	};
}

export function toWikiLinkNodes(
	value: string,
	assetOptions: WikiLinksOptions = {},
): PhrasingContent[] | undefined {
	const parts: PhrasingContent[] = [];
	let lastIndex = 0;
	let match: RegExpExecArray | null;

	wikiLinkRegex.lastIndex = 0;
	while ((match = wikiLinkRegex.exec(value)) !== null) {
		if (match.index > lastIndex) {
			parts.push(text(value.slice(lastIndex, match.index)));
		}

		const [fullMatch, media, rawPath = "", label] = match;
		const path = rawPath.trim();
		if (media) {
			const resolvedUrl = resolveMediaUrl(path, assetOptions);
			if (isSafeWikiUrl(rawPath) && isSafeWikiUrl(resolvedUrl)) {
				parts.push(mediaNode(path, resolvedUrl, label));
			} else {
				parts.push(text(fullMatch));
			}
		} else if (isSafeWikiUrl(rawPath)) {
			const linkNode: Link = {
				type: "link",
				url: path,
				children: [text(label || path)],
			};
			parts.push(linkNode);
		} else {
			parts.push(text(label || path));
		}

		lastIndex = match.index + match[0].length;
	}

	if (parts.length === 0) return;
	if (lastIndex < value.length) parts.push(text(value.slice(lastIndex)));
	return parts;
}

export function createUnifiedWikiLinks(
	assetOptions: WikiLinksOptions = {},
): Plugin<[], Root> {
	return () => (tree: Root) => {
		visit(tree, "text", (node, index, parent) => {
			if (index === undefined || !parent) return;

			const replacement = toWikiLinkNodes(node.value, assetOptions);
			if (!replacement) return;

			parent.children.splice(index, 1, ...replacement);
			return index + replacement.length;
		});
	};
}

export const unifiedWikiLinks: Plugin<[], Root> = createUnifiedWikiLinks();
