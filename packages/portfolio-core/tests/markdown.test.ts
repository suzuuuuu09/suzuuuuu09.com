import assert from "node:assert/strict";
import { describe, test } from "node:test";
import rehypeRaw from "rehype-raw";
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
	escapeHtml,
	headingLinks,
	remarkObsidian,
	stripObsidianComments,
	unifiedCaption,
	unifiedEmbedLinks,
	unifiedKatex,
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
			.use(unifiedKatex)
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
			.use(headingLinks)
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
			/<h1 id="heading"><a class="heading-anchor-container" href="#heading" aria-label="Headingへのリンク">/,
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
		assert.equal(escapeHtml('<a "b">'), "&lt;a &quot;b&quot;&gt;");
	});

	test("external-links normalizes uppercase protocols and keeps properties.rel when rel option is omitted", async () => {
		const processor = unified()
			.use(remarkParse)
			.use(remarkRehype)
			.use(
				createUnifiedExternalLinks({
					protocols: ["HTTPS"],
					properties: () => ({ rel: ["noopener"] }),
				}),
			)
			.use(rehypeStringify);

		const html = String(
			await processor.process("[Go](https://example.com) and [FTP](ftp://x)"),
		);
		assert.match(
			html,
			/<a href="https:\/\/example\.com" rel="noopener">Go<\/a>/,
		);
		assert.match(html, /<a href="ftp:\/\/x">FTP<\/a>/);
	});

	test("headingLinks reserves existing IDs and skips empty slugs", async () => {
		const processor = unified()
			.use(remarkParse)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(rehypeRaw)
			.use(headingLinks)
			.use(rehypeStringify, { allowDangerousHtml: true });

		const html = String(
			await processor.process(
				'<h2 id="intro">Existing</h2>\n\n## Intro\n\n## !!!',
			),
		);
		assert.match(html, /<h2 id="intro"><a /);
		assert.match(html, /<h2 id="intro-1"><a /);
		assert.match(html, /<h2>!!!<\/h2>/);
	});

	test("unifiedCaption transforms standalone caption before newline and inline element without nesting inside p", async () => {
		const processor = unified()
			.use(remarkParse)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(unifiedCaption)
			.use(rehypeStringify, { allowDangerousHtml: true });

		const html = String(await processor.process("_[!image] cap_\n**bold**"));
		assert.match(
			html,
			/<figure class="caption-figure"><figcaption class="caption caption-image">/,
		);
		assert.doesNotMatch(html, /<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?<figcaption/);
		assert.match(html, /<p><strong>bold<\/strong><\/p>/);
	});

	test("wiki-links treats colon-prefixed non-HTTP(S) targets as plain text to block custom URI schemes", async () => {
		const processor = unified()
			.use(remarkParse)
			.use(createUnifiedWikiLinks())
			.use(remarkRehype)
			.use(rehypeStringify);

		const html = String(await processor.process("[[Rust: Ownership]]"));
		assert.equal(html, "<p>Rust: Ownership</p>");
	});

	test("createUnifiedEmbedLinks deduplicates concurrent OGP fetches and tolerates rejected links", async () => {
		let ogpCalls = 0;
		const processor = unified()
			.use(remarkParse)
			.use(
				createUnifiedEmbedLinks({
					fetchOGP: async (url) => {
						ogpCalls += 1;
						if (url.includes("fail")) {
							throw new Error("boom");
						}
						return {
							title: `Title ${url}`,
							description: "",
							site_name: "example.com",
							image: "",
							favicon: "",
						};
					},
				}),
			)
			.use(remarkRehype, { allowDangerousHtml: true })
			.use(rehypeStringify, { allowDangerousHtml: true });

		const origWarn = console.warn;
		const warnings: unknown[] = [];
		console.warn = (...args: unknown[]) => warnings.push(args);
		try {
			const html = String(
				await processor.process(
					"[One](https://example.com/same)\n\n[Two](https://example.com/same)\n\n[Bad](https://example.com/fail)",
				),
			);
			assert.equal(ogpCalls, 2);
			assert.equal(
				(html.match(/Title https:\/\/example\.com\/same/g) ?? []).length,
				2,
			);
			assert.match(html, /<a href="https:\/\/example\.com\/fail">Bad<\/a>/);
			assert.equal(warnings.length, 1);
		} finally {
			console.warn = origWarn;
		}
	});
});
