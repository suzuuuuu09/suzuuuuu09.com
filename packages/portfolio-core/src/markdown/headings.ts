import GithubSlugger from "github-slugger";
import type { Element, ElementContent, Root } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);

function textContent(node: Element | ElementContent): string {
	if (node.type === "text") return node.value;
	if ("children" in node) {
		return node.children.map(textContent).join("");
	}
	return "";
}

export const headingLinks: Plugin<[], Root> = () => (tree) => {
	const slugger = new GithubSlugger();
	const reservedIds = new Set<string>();

	visit(tree, "element", (node) => {
		if (!HEADING_TAGS.has(node.tagName)) return;
		const existingId = node.properties.id;
		if (typeof existingId === "string" && existingId !== "") {
			reservedIds.add(existingId);
		}
	});

	visit(tree, "element", (node) => {
		if (!HEADING_TAGS.has(node.tagName)) return;

		if (node.properties.id === undefined) {
			const rawText = textContent(node);
			let candidate = slugger.slug(rawText);
			if (candidate !== "") {
				while (reservedIds.has(candidate)) {
					candidate = slugger.slug(rawText);
				}
				node.properties.id = candidate;
				reservedIds.add(candidate);
			}
		}

		const id = node.properties.id;
		if (typeof id !== "string" || id === "") return;

		const level = Number.parseInt(node.tagName.substring(1), 10);
		const headingText = textContent(node).trim();
		node.children.unshift({
			type: "element",
			tagName: "a",
			properties: {
				className: ["heading-anchor-container"],
				href: `#${id}`,
				ariaLabel: headingText
					? `${headingText}へのリンク`
					: "この見出しへのリンク",
			},
			children: [
				{
					type: "element",
					tagName: "span",
					properties: {
						className: [`heading-anchor heading-${level}`],
						// Keep the existing boolean HAST serialization: aria-hidden="".
						ariaHidden: true as unknown as "true",
					},
					children: [{ type: "text", value: "#".repeat(level) }],
				},
			],
		});
	});
};
