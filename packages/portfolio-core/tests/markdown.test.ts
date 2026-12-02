import assert from "node:assert/strict";
import { describe, test } from "node:test";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import {
	createUnifiedEmbedLinks,
	createUnifiedExternalLinks,
	createUnifiedWikiLinks,
	remarkObsidian,
	satteriHeadingLinks,
	stripObsidianComments,
	unifiedCaption,
	unifiedEmbedLinks,
	unifiedSatteriKatex,
} from "../src/markdown/index.ts";

describe("portfolio-core/markdown", () => {
	test("transforms Obsidian marks/comments, captions, KaTeX, headings, external links, and custom asset URLs without network calls", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => {
			throw new Error("/markdown must not perform implicit network fetches");
		};
		try {
			const defaultEmbedProcessor = unified()
				.use(remarkParse)
				.use(unifiedEmbedLinks)
				.use(remarkRehype, { allowDangerousHtml: true })
				.use(rehypeStringify, { allowDangerousHtml: true });
			const defaultHtml = String(
				await defaultEmbedProcessor.process(
					"[YT](https://www.youtube.com/watch?v=abc)",
				),
			);
			assert.match(
				defaultHtml,
				/href="https:\/\/www\.youtube\.com\/watch\?v=abc"/,
			);
		} finally {
			globalThis.fetch = originalFetch;
		}
		const processor = unified()
			.use(remarkParse)
			.use(remarkGfm)
			.use(remarkObsidian)
			.use(remarkMath)
			.use(unifiedSatteriKatex)
			.use(
				createUnifiedWikiLinks({
					resolveAssetUrl: (key) =>
						`/api/assets/draft?key=${encodeURIComponent(key)}`,
				}),
			)
			.use(
				createUnifiedEmbedLinks({
					safePreview: true,
				}),
			)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(unifiedCaption)
			.use(satteriHeadingLinks)
			.use(
				createUnifiedExternalLinks({
					target: "_blank",
					rel: ["nofollow", "noopener", "noreferrer"],
					properties: () => ({ className: ["external-link"] }),
				}),
			)
			.use(rehypeStringify, { allowDangerousHtml: true });

		const source = [
			"# Heading",
			"==Highlight== %%secret%% and ![[photo.webp|300]]",
			"_[!image] Caption_",
			"$E = mc^2$",
			"[`external`](https://example.com)",
			"[YouTube](https://www.youtube.com/watch?v=fixture)",
		].join("\n\n");

		const html = String(await processor.process(source));
		assert.match(
			html,
			/<h1 id="heading"><a class="heading-anchor-container" href="#heading">/,
		);
		assert.match(html, /<mark>Highlight<\/mark>/);
		assert.doesNotMatch(html, /secret/);
		assert.match(html, /src="\/api\/assets\/draft\?key=assets%2Fphoto\.webp"/);
		assert.match(html, /<figcaption class="caption caption-image">/);
		assert.match(html, /class="katex"/);
		assert.match(html, /class="external-link"/);
		assert.doesNotMatch(html, /<script/i);
		assert.doesNotMatch(html, /<iframe/i);
		assert.doesNotMatch(html, /onload=/i);
		assert.equal(stripObsidianComments("A %%hidden%% B"), "A  B");
	});
});
