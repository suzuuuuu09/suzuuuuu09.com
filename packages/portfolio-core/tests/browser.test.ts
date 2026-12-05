import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	type BrowserPreviewOptions,
	renderPreviewHtml,
} from "../src/browser/index.ts";

describe("portfolio-core/browser", () => {
	test("requires explicit resolveAssetUrl or assetBaseUrl so drafts never fall back to public R2", async () => {
		await assert.rejects(
			() =>
				renderPreviewHtml(
					"![[draft-photo.webp]]",
					{} as unknown as BrowserPreviewOptions,
				),
			/requires options\.resolveAssetUrl or a non-empty options\.assetBaseUrl/,
		);
		await assert.rejects(
			() => renderPreviewHtml("![[draft-photo.webp]]", { assetBaseUrl: "   " }),
			/requires options\.resolveAssetUrl or a non-empty options\.assetBaseUrl/,
		);
	});

	test("renders portfolio markdown features safely without network fetches", async () => {
		const originalFetch = globalThis.fetch;
		globalThis.fetch = async () => {
			throw new Error("renderPreviewHtml must never perform network requests");
		};

		try {
			const markdown = [
				"# Title",
				"==Highlighted== %%hidden comment%% with math $E = mc^2$.",
				"$$\na^2 + b^2 = c^2\n$$",
				"![[draft-photo.webp|400]]",
				"_[!image] Draft image_",
				"> [!note] Callout\n> Body line",
				"```ts\nconst ok = true;\n```",
				"```mermaid\ngraph TD;\nA-->B;\n```",
				"```tree\nsrc/\n  index.ts # entry\n```",
				"| A |\n| --- |\n| 1 |",
				"- [x] Done task",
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
			assert.match(html, /class="katex-display"/);
			assert.match(
				html,
				/src="\/api\/assets\/draft\?key=assets%2Fdraft-photo\.webp"/,
			);
			assert.match(
				html,
				/<figure class="caption-figure"><figcaption class="caption caption-image">/,
			);
			assert.doesNotMatch(html, /<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?<figcaption/);
			assert.match(html, /data-callout-type="note"/);
			assert.match(html, /<pre><code class="language-ts">/);
			assert.match(html, /data-preview-fallback="mermaid"/);
			assert.match(html, /remark-file-tree/);
			assert.match(html, /--tree-depth:\s*0/);
			assert.match(html, /--tree-icon-light:\s*#[0-9a-fA-F]{3,8}/);
			assert.match(html, /type="checkbox"/);
			assert.match(html, /<h2[^>]*>[\s\S]*脚注<\/h2>/);
			assert.match(html, /id="user-content-fn-1"/);
			assert.match(html, /href="#user-content-fn-1"/);
			assert.match(html, /class="external-link"/);
			assert.match(html, /data-preview-embed="youtube"/);
			assert.doesNotMatch(html, /<script/i);
			assert.doesNotMatch(html, /<iframe/i);
			assert.doesNotMatch(html, /evil\.example/i);
			assert.doesNotMatch(html, /onerror=/i);
			assert.doesNotMatch(html, /onload=/i);
		} finally {
			globalThis.fetch = originalFetch;
		}
	});

	test("strips XSS vectors including obfuscated attributes, mXSS, RAWTEXT/RCDATA, CSS/meta leaks, SMIL, and dangerous URIs", async () => {
		const markdown = [
			"<div><img/onerror=alert(2) src=x></div>",
			'<div><img src="x"onerror=alert(3)></div>',
			'<img title=">" onerror=alert(4)>',
			'<a href="javascript&#58;alert(5)">bad1</a>',
			"[bad2](java&#x09;script:alert(6))",
			'<a href="java&#x09;script:alert(7)">bad3</a>',
			'<div><noscript><p title="</noscript><img src=x onerror=alert(9)>"></noscript></div>',
			'<p title="</noscript><img src=x onerror=alert(10)>">safe</p>',
			"<div><style>body{display:none}</style><template><img src=x onerror=alert(11)></template></div>",
			'<style><p title="</style><img src=x onerror=alert(12)>"></style>',
			'<textarea><p title="</textarea><img src=x onerror=alert(13)>"></textarea>',
			'<title><p title="</title><img src=x onerror=alert(14)>"></title>',
			"<xmp><img src=x onerror=alert(15)></xmp>",
			'<style>@import url("https://attacker.example/leak.css"); body { display: none !important; }</style>',
			'<link rel="stylesheet" href="https://attacker.example/leak.css">',
			'<meta http-equiv="refresh" content="0;url=javascript:alert(16)">',
			'<base href="https://attacker.example/">',
			"<!-- > <img src=x onerror=alert(17)> -->",
			'<div><svg><a href="https://example.com"><set attributeName="href" to="javascript:alert(18)" /><animate attributeName="href" values="javascript:alert(19)" />ok</a><a xlink:href="javascript:alert(20)">svg-xlink</a><style><img src=x onerror=alert(23)></style><title><img src=x onerror=alert(24)></title></svg></div>',
			'<form action="javascript:alert(21)"><button formaction="javascript:alert(22)">submit</button></form>',
			'<div style="background:url(https://attacker.example/leak.png)">styled</div>',
			"![Remote](https://attacker.example/tracker.png)",
			'<img src="https://attacker.example/wiki.png">',
			'<img src="//attacker.example/proto.png">',
			'<video src="https://attacker.example/v.mp4" poster="https://attacker.example/p.png"><source src="https://attacker.example/s.mp4"></video>',
			'<img src="/api/assets/draft/../secret.png">',
			'<img src="/api/assets/draft-evil/leak.png">',
		].join("\n\n");

		const { html } = await renderPreviewHtml(markdown, {
			assetBaseUrl: "/api/assets/draft",
		});
		assert.doesNotMatch(html, /onerror=/i);
		assert.doesNotMatch(html, /onload=/i);
		assert.doesNotMatch(html, /javascript:/i);
		assert.doesNotMatch(html, /javascript&#58;/i);
		assert.doesNotMatch(html, /java%09script:/i);
		assert.doesNotMatch(html, /<script/i);
		assert.doesNotMatch(html, /<iframe/i);
		assert.doesNotMatch(html, /<object/i);
		assert.doesNotMatch(html, /<embed/i);
		assert.doesNotMatch(html, /<noscript/i);
		assert.doesNotMatch(html, /<\/noscript/i);
		assert.doesNotMatch(html, /<style\b/i);
		assert.doesNotMatch(html, /<template\b/i);
		assert.doesNotMatch(html, /<textarea\b/i);
		assert.doesNotMatch(html, /<title\b/i);
		assert.doesNotMatch(html, /<xmp\b/i);
		assert.doesNotMatch(html, /<link\b/i);
		assert.doesNotMatch(html, /<meta\b/i);
		assert.doesNotMatch(html, /<base\b/i);
		assert.doesNotMatch(html, /<set\b/i);
		assert.doesNotMatch(html, /<animate\b/i);
		assert.doesNotMatch(html, /<form\b/i);
		assert.doesNotMatch(html, /xlink:href/i);
		assert.doesNotMatch(html, /formaction/i);
		assert.doesNotMatch(html, /@import/i);
		assert.doesNotMatch(html, /attacker\.example/i);
		assert.doesNotMatch(html, /secret\.png/i);
		assert.doesNotMatch(html, /draft-evil/i);
		assert.match(html, /<p>safe<\/p>/);
		assert.match(html, /<div>styled<\/div>/);
	});

	test("restricts preview media to approved injected assetBaseUrl paths and blocks mismatched origins or traversal", async () => {
		const relative = await renderPreviewHtml(
			"![[photo.webp]]\n\n![Approved](/api/assets/draft/nested/ok.webp)\n\n![Evil](/api/assets/draft/../secret.webp)\n\n![Other](https://other.example/a.png)",
			{ assetBaseUrl: "/api/assets/draft" },
		);
		assert.match(
			relative.html,
			/src="\/api\/assets\/draft\/assets\/photo\.webp"/,
		);
		assert.match(relative.html, /src="\/api\/assets\/draft\/nested\/ok\.webp"/);
		assert.doesNotMatch(relative.html, /secret\.webp/i);
		assert.doesNotMatch(relative.html, /other\.example/i);

		const httpsBase = await renderPreviewHtml(
			"![[photo.webp]]\n\n![Approved](https://preview.example/media/ok.webp)\n\n![PrefixCollision](https://preview.example.evil/media/a.png)\n\n![Traversal](https://preview.example/media/../secret.webp)\n\n![Other](https://other.example/a.png)",
			{ assetBaseUrl: "https://preview.example/media" },
		);
		assert.match(
			httpsBase.html,
			/src="https:\/\/preview\.example\/media\/assets\/photo\.webp"/,
		);
		assert.match(
			httpsBase.html,
			/src="https:\/\/preview\.example\/media\/ok\.webp"/,
		);
		assert.doesNotMatch(httpsBase.html, /preview\.example\.evil/i);
		assert.doesNotMatch(httpsBase.html, /secret\.webp/i);
		assert.doesNotMatch(httpsBase.html, /other\.example/i);
	});

	test("reports hasMath: false when only currency dollars or code dollars appear", async () => {
		for (const source of [
			"価格は $100 です。",
			"`$E=mc^2$`\n\n```\n$y$\n```",
		]) {
			const { html, hasMath } = await renderPreviewHtml(source, {
				assetBaseUrl: "/api/assets/draft",
			});
			assert.equal(hasMath, false);
			assert.doesNotMatch(html, /class="katex"/);
		}
	});
});
