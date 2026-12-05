import type { Element, Properties, Root } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

type OptionValue<T> = T | ((node: Element) => T);

export interface ExternalLinksOptions {
	protocols?: string[];
	target?: OptionValue<string | undefined>;
	rel?: OptionValue<string | string[] | false | undefined>;
	properties?: OptionValue<Properties | undefined>;
	test?: (node: Element) => boolean;
}

const DEFAULT_PROTOCOLS = ["http", "https"];
const DEFAULT_REL = ["nofollow"];

function resolveOption<T>(
	option: OptionValue<T> | undefined,
	node: Element,
): T | undefined {
	return typeof option === "function"
		? (option as (node: Element) => T)(node)
		: option;
}

function isExternalHref(href: string, protocols: readonly string[]): boolean {
	if (href.startsWith("//")) return true;
	const match = href.match(/^([a-zA-Z][a-zA-Z\d+.-]*):/);
	return match ? protocols.includes((match[1] ?? "").toLowerCase()) : false;
}

function normalizeRel(
	value: string | string[] | false | undefined,
): string[] | undefined {
	if (value === false) return undefined;
	if (value === undefined) return [...DEFAULT_REL];
	if (typeof value === "string") {
		return value.trim().split(/\s+/).filter(Boolean);
	}
	return [...value];
}

export function createUnifiedExternalLinks(
	options: ExternalLinksOptions = {},
): Plugin<[], Root> {
	const protocols = (options.protocols ?? DEFAULT_PROTOCOLS).map((protocol) =>
		protocol.toLowerCase(),
	);

	return () => (tree) => {
		visit(tree, "element", (node) => {
			if (node.tagName !== "a") return;

			const href = node.properties.href;
			if (typeof href !== "string") return;
			if (options.test && !options.test(node)) return;
			if (!isExternalHref(href, protocols)) return;

			const extraProps = resolveOption(options.properties, node);
			if (extraProps) {
				for (const [key, value] of Object.entries(extraProps)) {
					if (value !== undefined) {
						node.properties[key] = structuredClone(value);
					}
				}
			}

			const rawRel = resolveOption(options.rel, node);
			if (rawRel !== undefined) {
				const rel = normalizeRel(rawRel);
				if (rel && rel.length > 0) {
					node.properties.rel = rel;
				}
			} else if (node.properties.rel === undefined) {
				node.properties.rel = [...DEFAULT_REL];
			}

			const target = resolveOption(options.target, node);
			if (target) {
				node.properties.target = target;
			}
		});
	};
}
