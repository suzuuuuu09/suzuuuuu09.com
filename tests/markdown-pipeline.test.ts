import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createMarkdownProcessor,
	type UnifiedResolvedOptions,
} from "@astrojs/markdown-remark";
import { createNodeUnifiedEmbedLinks as createUnifiedEmbedLinks } from "@suzuuuuu09/portfolio-core/node";
import type { Root } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

const config = (await import(
	new URL("../astro.config.mjs", import.meta.url).href
)) as {
	default: { markdown?: { processor?: { options: UnifiedResolvedOptions } } };
	embedLinksPlugin: unknown;
};
const options = config.default.markdown?.processor?.options;
if (!options) throw new Error("Astro Markdown processor is not configured");
const processor = await createMarkdownProcessor(options);

test("keeps all heading levels and configured captions in synthetic Markdown", async () => {
	const source = [
		...Array.from(
			{ length: 6 },
			(_, index) => `${"#".repeat(index + 1)} H${index + 1} 見出し`,
		),
		"| Column |\n| --- |\n| Value |",
		"_[!table] Synthetic table_",
		"![[fixture.webp]]",
		"_[!image] Synthetic image_",
		"![[fixture-2.webp]]",
		"_[!image] Second synthetic image_",
	].join("\n\n");
	const { code: html } = await processor.render(source);

	for (let level = 1; level <= 6; level += 1) {
		assert.match(
			html,
			new RegExp(
				`<h${level} id="h${level}-見出し"><a class="heading-anchor-container" href="#h${level}-見出し" aria-label="H${level} 見出しへのリンク"><span class="heading-anchor heading-${level}" aria-hidden="">${"#".repeat(level)}</span></a>H${level} 見出し</h${level}>`,
			),
		);
	}
	assert.equal(
		(html.match(/class="caption caption-(?:image|table|video)"/g) ?? []).length,
		3,
	);
	assert.match(html, /<span>Synthetic image<\/span>/);
	assert.match(html, /<span>Second synthetic image<\/span>/);
});

test("ignores heading comments, keeps duplicate hrefs and resets slugs between documents", async () => {
	const first = await processor.render(
		"# Hello<!-- ignored -->\n\n# Hello\n\n# Hello",
	);
	const second = await processor.render("# Hello");

	assert.match(
		first.code,
		/<h1 id="hello"><a class="heading-anchor-container" href="#hello" aria-label="Helloへのリンク"><span class="heading-anchor heading-1" aria-hidden="">#<\/span><\/a>Hello<!-- ignored --><\/h1>/,
	);
	for (const suffix of [1, 2]) {
		assert.match(
			first.code,
			new RegExp(
				`<h1 id="hello-${suffix}"><a class="heading-anchor-container" href="#hello-${suffix}" aria-label="Helloへのリンク"><span class="heading-anchor heading-1" aria-hidden="">#</span></a>Hello</h1>`,
			),
		);
	}
	assert.match(second.code, /<h1 id="hello">/);
	assert.doesNotMatch(second.code, /id="hello-[12]"/);
});

test("uses the configured external-link attributes, preserves classes and leaves internal links alone", async () => {
	const addExistingClass: Plugin<[], Root> = () => (tree) => {
		visit(tree, "element", (node) => {
			if (node.properties.href === "https://with-class.example") {
				node.properties.className = ["existing-link"];
			}
		});
	};
	const processor = await createMarkdownProcessor({
		...options,
		rehypePlugins: [addExistingClass, ...options.rehypePlugins],
	});
	const { code } = await processor.render(
		[
			"[`external`](https://example.com)",
			"[absolute internal](/foo)",
			"[relative](./foo)",
			"[fragment](#section)",
			"[mailto](mailto:test@example.com)",
			"[tel](tel:+81000000000)",
			"[`existing`](https://with-class.example)",
		].join("\n\n"),
	);

	assert.equal(
		code,
		`<p><a href="https://example.com" class="external-link" rel="nofollow noopener noreferrer" target="_blank"><code>external</code></a></p>
<p><a href="/foo">absolute internal</a></p>
<p><a href="./foo">relative</a></p>
<p><a href="#section">fragment</a></p>
<p><a href="mailto:test@example.com">mailto</a></p>
<p><a href="tel:+81000000000">tel</a></p>
<p><a href="https://with-class.example" class="existing-link external-link" rel="nofollow noopener noreferrer" target="_blank"><code>existing</code></a></p>`,
	);
});

test("renders every supported embed service using synthetic URLs", async () => {
	const services: Array<[string, RegExp]> = [
		[
			"https://www.youtube.com/watch?v=fixture",
			/<div class="youtube-embed"><iframe src="https:\/\/www\.youtube\.com\/embed\/fixture"/,
		],
		[
			"https://www.youtube.com/shorts/fixture",
			/<div class="youtube-shorts-embed"><iframe src="https:\/\/www\.youtube\.com\/embed\/fixture"/,
		],
		[
			"https://x.com/fixture/status/123456789",
			/class="twitter-embed"[\s\S]*data-twitter-tweet-id="123456789"/,
		],
		[
			"https://open.spotify.com/track/fixture",
			/<div class="spotify-embed"><iframe src="https:\/\/open\.spotify\.com\/embed\/track\/fixture"/,
		],
		[
			"https://docs.google.com/presentation/d/fixture/edit",
			/class="google-slides-wrapper"[\s\S]*src="https:\/\/docs\.google\.com\/presentation\/d\/fixture\/embed\?start=false&#x26;loop=false&#x26;delayms=3000"[\s\S]*title="fixture"/,
		],
		[
			"https://gist.github.com/fixture/123456",
			/class="github-gist-embed-container"[\s\S]*src="https:\/\/gist\.github\.com\/fixture\/123456\.js"/,
		],
		[
			"https://codepen.io/fixture/pen/abcDEF",
			/class="codepen-embed-container"[\s\S]*data-slug-hash="abcDEF"/,
		],
		[
			"https://fixture.hatenablog.com/entry/fixture",
			/<div class="hatena-blog-embed"><iframe src="https:\/\/hatenablog-parts\.com\/embed\?url=https%3A%2F%2Ffixture\.hatenablog\.com%2Fentry%2Ffixture"/,
		],
		[
			"https://note.com/fixture/n/abc123",
			/class="note-embed"[\s\S]*src="https:\/\/note\.com\/embed\/notes\/abc123"/,
		],
		[
			"https://soundcloud.com/fixture/track",
			/<div class="soundcloud-embed"><iframe src="https:\/\/w\.soundcloud\.com\/player\/\?url=https%3A%2F%2Fsoundcloud\.com%2Ffixture%2Ftrack"/,
		],
		[
			"https://www.reddit.com/r/fixture/comments/abc123/example/",
			/<div class="reddit-embed"><blockquote class="reddit-embed-bq"[^>]*><a href="https:\/\/www\.reddit\.com\/r\/fixture\/comments\/abc123\/example\/"/,
		],
		[
			"https://speakerdeck.com/fixture/example",
			/<div class="speaker-deck-embed"><iframe src="https:\/\/speakerdeck\.com\/player\/fixture"/,
		],
		[
			"https://example.com/fixture",
			/class="link-card other [\s\S]*Title for https:\/\/example\.com\/fixture/,
		],
	];

	const embedLinks = createUnifiedEmbedLinks({
		fetchOembedHtml: async (endpoint) => {
			if (endpoint.startsWith("https://www.youtube.com/oembed")) {
				return '<iframe src="https://www.youtube.com/embed/fixture" width="560" height="315"></iframe>';
			}
			if (endpoint.startsWith("https://open.spotify.com/oembed")) {
				return '<iframe src="https://open.spotify.com/embed/track/fixture" width="100%" height="352"></iframe>';
			}
			if (endpoint.startsWith("https://soundcloud.com/oembed")) {
				return '<iframe src="https://w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Ffixture%2Ftrack" width="100%" height="400"></iframe>';
			}
			if (endpoint.startsWith("https://hatena.blog/oembed")) {
				return '<iframe src="https://hatenablog-parts.com/embed?url=https%3A%2F%2Ffixture.hatenablog.com%2Fentry%2Ffixture"></iframe>';
			}
			if (endpoint.startsWith("https://www.reddit.com/oembed")) {
				return '<blockquote class="reddit-embed-bq"><a href="https://www.reddit.com/r/fixture/comments/abc123/example/">Example</a></blockquote><script async src="https://embed.reddit.com/widgets.js"></script>';
			}
			if (endpoint.startsWith("https://speakerdeck.com/oembed.json")) {
				return '<iframe src="https://speakerdeck.com/player/fixture" width="710" height="399"></iframe>';
			}
			return null;
		},
		fetchOGP: async (url) => ({
			title: `Title for ${url}`,
			description: "Description",
			site_name: new URL(url).hostname,
			image: "",
			favicon: "",
		}),
	});
	const processor = await createMarkdownProcessor({
		...options,
		remarkPlugins: options.remarkPlugins.map((plugin) =>
			plugin === config.embedLinksPlugin ? embedLinks : plugin,
		),
	});
	for (const [url, expected] of services) {
		const { code } = await processor.render(`[fixture](${url})`);
		assert.match(code, expected, url);
	}
});
