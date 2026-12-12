import { escapeHtml } from "@suzuuuuu09/portfolio-core/markdown";
import twemoji from "twemoji";

const SKIP_EMOJI_SELECTOR = "pre, code, kbd, samp, script, style, textarea";

const twemojiOptions = {
	folder: "svg",
	ext: ".svg",
	attributes: () => {
		return {
			loading: "lazy",
			decoding: "async",
		};
	},
};

export function renderEmojiHtml(text: string): string | null {
	const escaped = escapeHtml(text);
	const parsed = twemoji.parse(escaped, twemojiOptions);
	return parsed === escaped ? null : parsed;
}

function collectEmojiTextNodes(root: ParentNode): Text[] {
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode(node) {
			const text = node.nodeValue ?? "";
			if (!text.trim()) return NodeFilter.FILTER_REJECT;

			const parentElement = node.parentElement;
			if (parentElement?.closest(SKIP_EMOJI_SELECTOR)) {
				return NodeFilter.FILTER_REJECT;
			}

			return NodeFilter.FILTER_ACCEPT;
		},
	});

	const nodes: Text[] = [];
	let currentNode = walker.nextNode();
	while (currentNode) {
		nodes.push(currentNode as Text);
		currentNode = walker.nextNode();
	}

	return nodes;
}

function replaceTextNodeWithEmojiImages(node: Text) {
	const text = node.nodeValue ?? "";
	const parsed = renderEmojiHtml(text);

	if (parsed === null || !node.parentNode) return;

	const template = document.createElement("template");
	template.innerHTML = parsed;
	node.parentNode.replaceChild(template.content, node);
}

// Twemojiの初期化
export function initTwemoji() {
	const emojiTextNodes = collectEmojiTextNodes(document.body);

	for (const textNode of emojiTextNodes) {
		replaceTextNodeWithEmojiImages(textNode);
	}
}
