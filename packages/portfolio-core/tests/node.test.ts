import assert from "node:assert/strict";
import { describe, test } from "node:test";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import {
	assertSafePublicUrl,
	createNodeUnifiedEmbedLinks,
	normalizeFaviconUrl,
	sanitizeOembedHtml,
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

	test("sanitizeOembedHtml keeps allowlisted HTTPS iframes and rejects disallowed hosts", () => {
		const sanitized = sanitizeOembedHtml(
			'<iframe src="https://www.youtube.com/embed/abc" onload="alert(1)"></iframe><script>alert(1)</script>',
			["www.youtube.com"],
			{ fillContainer: true },
		);
		assert.ok(sanitized);
		assert.match(
			sanitized,
			/^<iframe src="https:\/\/www\.youtube\.com\/embed\/abc" .*width="100%" height="100%"/,
		);
		assert.doesNotMatch(sanitized, /<script|onload=/);

		assert.equal(
			sanitizeOembedHtml('<iframe src="https://evil.example/embed"></iframe>', [
				"www.youtube.com",
			]),
			null,
		);
	});

	test("assertSafePublicUrl blocks private/loopback targets and allows public HTTPS URLs", () => {
		assert.throws(() => assertSafePublicUrl("http://127.0.0.1/secret"));
		assert.throws(() => assertSafePublicUrl("http://localhost:3000/"));
		assert.equal(
			assertSafePublicUrl("https://example.com/post").hostname,
			"example.com",
		);
	});
});
