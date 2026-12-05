import type { Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { detectLinkType } from "./detect.js";
import { getLinkTitle, toEmbedNode } from "./mdast.js";
import { processLink } from "./processors.js";
import type {
	EmbedContext,
	EmbedLinksOptions,
	OgpCache,
	OgpData,
} from "./types.js";

export function createUnifiedEmbedLinks(
	options: EmbedLinksOptions = {},
): Plugin<[], Root> {
	return () => {
		const cache: OgpCache = new Map();

		return async (tree: Root) => {
			const inFlightOgp = new Map<string, Promise<OgpData>>();
			const pending: Promise<void>[] = [];

			visit(tree, "link", (node, index, parent) => {
				if (!parent || typeof index !== "number") return;

				const urlType = detectLinkType(node);
				if (urlType === "skip") return;

				pending.push(
					(async () => {
						const ctx: EmbedContext = {
							url: node.url,
							linkTitle: getLinkTitle(node),
							cache,
							inFlightOgp,
							...options,
						};
						const result = await processLink(ctx, urlType);
						if (!result) return;

						parent.children[index] = toEmbedNode(result);
					})(),
				);
			});

			const results = await Promise.allSettled(pending);
			for (const outcome of results) {
				if (outcome.status === "rejected") {
					console.warn("[embed-links] failed to process link:", outcome.reason);
				}
			}
		};
	};
}

export const unifiedEmbedLinks: Plugin<[], Root> = createUnifiedEmbedLinks();
