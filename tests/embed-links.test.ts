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

	assert.match(html, /class="youtube-embed"/);
	assert.match(
		html,
		/<iframe src="https:\/\/www\.youtube\.com\/embed\/abc123" title="Demo &quot;Video&quot;" width="100%" height="100%" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"/,
	);
	assert.equal(html.includes("<script>"), false);
	assert.equal(html.includes("onload="), false);
});

test("preserves Spotify encrypted-media allow policy, Hatena card sizing, Speaker Deck aspect ratio, and Reddit blockquote embeds", async () => {
	const processor = unified()
		.use(remarkParse)
		.use(
			createUnifiedEmbedLinks({
				fetchOembedHtml: async (endpoint) => {
					if (endpoint.startsWith("https://open.spotify.com/oembed")) {
						return '<iframe style="border-radius:12px" src="https://open.spotify.com/embed/track/abc123" width="100%" height="352" frameBorder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe>';
					}
					if (endpoint.startsWith("https://hatena.blog/oembed")) {
						return '<iframe src="https://hatenablog-parts.com/embed?url=https%3A%2F%2Fexample.hatenablog.com%2Fentry%2F1" title="Hatena Entry" style="width: 100%; height: 190px; max-width: 500px;" frameborder="0" scrolling="no"></iframe>';
					}
					if (endpoint.startsWith("https://speakerdeck.com/oembed.json")) {
						return '<iframe class="speakerdeck-iframe" frameborder="0" src="https://speakerdeck.com/player/deck123" title="4:3 Deck" allowfullscreen="true" style="border: 0px; width: 100%; aspect-ratio: 800 / 600;" width="800" height="600"></iframe>';
					}
					if (endpoint.startsWith("https://www.reddit.com/oembed")) {
						return '<blockquote class="reddit-embed-bq"><a href="https://www.reddit.com/r/rust/comments/abc123/post/">Post</a></blockquote><script async src="https://evil.example/xss.js"></script>';
					}
					return null;
				},
			}),
		)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true });

	const spotify = String(
		await processor.process("[Spotify](https://open.spotify.com/track/abc123)"),
	);
	assert.match(spotify, /class="spotify-embed"/);
	assert.match(
		spotify,
		/allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"/,
	);

	const hatena = String(
		await processor.process("[Hatena](https://example.hatenablog.com/entry/1)"),
	);
	assert.match(hatena, /class="hatena-blog-embed"/);
	assert.match(
		hatena,
		/style="width: 100%; max-width: 500px; height: 190px; border: 0;"/,
	);

	const speakerDeck = String(
		await processor.process("[Speaker Deck](https://speakerdeck.com/user/deck123)"),
	);
	assert.match(speakerDeck, /class="speaker-deck-embed"/);
	assert.match(
		speakerDeck,
		/style="width: 100%; height: auto; aspect-ratio: 800 \/ 600; border: 0;"/,
	);

	const reddit = String(
		await processor.process(
			"[Reddit Post](https://www.reddit.com/r/rust/comments/abc123/post/)",
		),
	);
	assert.match(reddit, /class="reddit-embed"/);
	assert.match(reddit, /<blockquote class="reddit-embed-bq"/);
	assert.match(reddit, /src="https:\/\/embed\.reddit\.com\/widgets\.js"/);
	assert.equal(reddit.includes("evil.example"), false);
});

test("parses valid iframes with '>' inside quoted attributes and ignores commented iframes", () => {
	const html = sanitizeOembedHtml(
		'<!-- <iframe src="https://evil.example/commented"></iframe> --><iframe title="A > B" src="https://www.youtube.com/embed/abc123" width="560" height="315"></iframe>',
		["www.youtube.com"],
	);

	assert.ok(html !== null);
	assert.match(
		html,
		/<iframe src="https:\/\/www\.youtube\.com\/embed\/abc123" title="A &gt; B" width="560" height="315"/,
	);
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
