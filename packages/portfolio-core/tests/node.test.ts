import assert from "node:assert/strict";
import { describe, test } from "node:test";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import {
	createNodeUnifiedEmbedLinks,
	normalizeFaviconUrl,
} from "../src/node/index.ts";

describe("portfolio-core/node", () => {
	test("normalizeFaviconUrl resolves absolute, protocol-relative, and relative URLs", () => {
		assert.equal(
			normalizeFaviconUrl(
				"https://example.com/post",
				"//cdn.example.com/icon.png",
			),
			"https://cdn.example.com/icon.png",
		);
		assert.equal(
			normalizeFaviconUrl("https://example.com/post", "/favicon.ico"),
			"https://example.com/favicon.ico",
		);
	});

	test("createNodeUnifiedEmbedLinks renders link cards using injected fetchers", async () => {
		const processor = unified()
			.use(remarkParse)
			.use(
				createNodeUnifiedEmbedLinks({
					fetchOembedHtml: async () => null,
					fetchOGP: async (url) => ({
						title: "Stubbed Title",
						description: "Stubbed Description",
						site_name: new URL(url).hostname,
						image: "",
						favicon: "",
					}),
				}),
			)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(rehypeStringify, { allowDangerousHtml: true });

		const html = String(
			await processor.process("[Example](https://example.com/article)"),
		);
		assert.match(html, /Stubbed Title/);
		assert.match(html, /class="link-card other/);
	});
});
