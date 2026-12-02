import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { renderPreviewHtml } from "../src/browser/index.ts";

describe("portfolio-core/browser", () => {
	test("renders portfolio markdown features safely without network fetches", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => {
			throw new Error("renderPreviewHtml must never perform network requests");
		};

		try {
			const markdown = [
				"# Title",
				"==Highlighted== %%hidden comment%% with math $E = mc^2$.",
				"![[draft-photo.webp|400]]",
				"_[!image] Draft image_",
				"> [!note] Callout\n> Body line",
				"```ts\nconst ok = true;\n```",
				"```mermaid\ngraph TD;\nA-->B;\n```",
				"```tree\nsrc/\n  index.ts\n```",
				"| A |\n| --- |\n| 1 |",
				"Note[^1]\n\n[^1]: Footnote item",
				"[`external`](https://example.com) and [YouTube](https://www.youtube.com/watch?v=fixture)",
				'<script>alert("xss")</script><iframe src="https://evil.example"></iframe><img src="https://evil.example/img.png" onerror="alert(1)" />',
			].join("\n\n");

			const { html, hasMath } = await renderPreviewHtml(markdown, {
				resolveAssetUrl: (key) =>
					`/api/assets/draft?key=${encodeURIComponent(key)}`,
			});

			assert.equal(hasMath, true);
			assert.match(html, /<mark>Highlighted<\/mark>/);
			assert.doesNotMatch(html, /hidden comment/);
			assert.match(html, /class="katex"/);
			assert.match(
				html,
				/src="\/api\/assets\/draft\?key=assets%2Fdraft-photo\.webp"/,
			);
			assert.match(html, /<figcaption class="caption caption-image">/);
			assert.match(html, /data-callout-type="note"/);
			assert.match(html, /<pre><code class="language-ts">/);
			assert.match(html, /data-preview-fallback="mermaid"/);
			assert.match(html, /remark-file-tree/);
			assert.match(html, /<h2[^>]*>[\s\S]*脚注<\/h2>/);
			assert.match(html, /class="external-link"/);
			assert.match(html, /data-preview-embed="youtube"/);
			assert.doesNotMatch(html, /<script/i);
			assert.doesNotMatch(html, /<iframe/i);
			assert.doesNotMatch(html, /onerror=/i);
			assert.doesNotMatch(html, /onload=/i);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("strips XSS vectors including obfuscated attributes and URIs", async () => {
		const markdown = [
			"<div><img/onerror=alert(2) src=x></div>",
			'<div><img src="x"onerror=alert(3)></div>',
			'<img title=">" onerror=alert(4)>',
			'<a href="javascript&#58;alert(5)">bad1</a>',
			"[bad2](java&#x09;script:alert(6))",
			'<a href="java&#x09;script:alert(7)">bad3</a>',
		].join("\n\n");

		const { html } = await renderPreviewHtml(markdown);
		assert.doesNotMatch(html, /onerror=/i);
		assert.doesNotMatch(html, /onload=/i);
		assert.doesNotMatch(html, /javascript:/i);
		assert.doesNotMatch(html, /javascript&#58;/i);
		assert.doesNotMatch(html, /java%09script:/i);
		assert.doesNotMatch(html, /<script/i);
		assert.doesNotMatch(html, /<iframe/i);
	});

	test("reports hasMath: false when only currency dollars or code dollars appear", async () => {
		for (const source of [
			"価格は $100 です。",
			"`$E=mc^2$`\n\n```\n$y$\n```",
		]) {
			const { html, hasMath } = await renderPreviewHtml(source);
			assert.equal(hasMath, false);
			assert.doesNotMatch(html, /class="katex"/);
		}
	});
});
