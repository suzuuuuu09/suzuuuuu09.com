import assert from "node:assert/strict";
import { test } from "node:test";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { sanitizeOembedHtml } from "../src/lib/satteri/embed-links/processors";
import unifiedEmbedLinks, {
	createUnifiedEmbedLinks,
} from "../src/lib/satteri/embed-links/unified";

test("replaces Google Slides links in Astro's existing Unified pipeline", async () => {
	const file = await unified()
		.use(remarkParse)
		.use(unifiedEmbedLinks)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true })
		.process("[Slides](https://docs.google.com/presentation/d/abc123/edit)");

	assert.match(
		String(file),
		/src="https:\/\/docs\.google\.com\/presentation\/d\/abc123\/embed\?start=false&amp;loop=false&amp;delayms=3000"/,
	);
	assert.match(String(file), /title="Slides"/);
});

test("keeps the original link when an embed fetch fails", async () => {
	const file = await unified()
		.use(remarkParse)
		.use(
			createUnifiedEmbedLinks({
				fetchOembedHtml: async () => null,
			}),
		)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify)
		.process("[YouTube](https://youtu.be/abc123)");

	assert.match(String(file), /href="https:\/\/youtu\.be\/abc123"/);
	assert.doesNotMatch(String(file), /youtube-embed/);
});

test("sanitizes oEmbed HTML and strips injected scripts or handlers", async () => {
	const file = await unified()
		.use(remarkParse)
		.use(
			createUnifiedEmbedLinks({
				fetchOembedHtml: async () =>
					'<iframe width="560" height="315" src="https://www.youtube.com/embed/abc123" title="Demo &quot;Video&quot;" onload="alert(1)"></iframe><script>alert(1)</script>',
			}),
		)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true })
		.process("[YouTube](https://youtu.be/abc123)");
	const html = String(file);

	assert.match(html, /class="embed-container youtube-embed"/);
	assert.match(
		html,
		/<iframe src="https:\/\/www\.youtube\.com\/embed\/abc123" title="Demo &quot;Video&quot;" width="100%" height="100%"/,
	);
	assert.equal(html.includes("<script>"), false);
	assert.equal(html.includes("onload="), false);
});

test("rejects oEmbed iframes from disallowed hosts or non-HTTPS protocols", async () => {
	assert.equal(
		sanitizeOembedHtml('<iframe src="https://evil.example/embed"></iframe>', [
			"www.youtube.com",
		]),
		null,
	);
	assert.equal(
		sanitizeOembedHtml('<iframe src="javascript:alert(1)"></iframe>', [
			"www.youtube.com",
		]),
		null,
	);
	assert.equal(
		sanitizeOembedHtml("<script>alert(1)</script>", ["www.youtube.com"]),
		null,
	);
});

test("reuses the OGP cache across documents", async () => {
	let fetchCount = 0;
	const processor = unified()
		.use(remarkParse)
		.use(
			createUnifiedEmbedLinks({
				fetchOGP: async () => {
					fetchCount += 1;
					return { title: "Title", site_name: "example.com" };
				},
			}),
		)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify);

	await processor.process("[One](https://example.com/article)");
	await processor.process("[Two](https://example.com/article)");

	assert.equal(fetchCount, 1);
});
