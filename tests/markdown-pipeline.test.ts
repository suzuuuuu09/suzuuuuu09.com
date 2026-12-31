import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createMarkdownProcessor,
	type UnifiedResolvedOptions,
} from "@astrojs/markdown-remark";
import { stripObsidianComments } from "@suzuuuuu09/portfolio-core/markdown";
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

const offlineProcessor = await createMarkdownProcessor({
	...options,
	remarkPlugins: options.remarkPlugins.filter(
		(plugin) => plugin !== config.embedLinksPlugin,
	),
});

const visibleText = (html: string) =>
	html.replace(/<!--[\s\S]*?-->|<[^>]*>/g, "").replace(/\s+/g, "");

const commentCases: Array<{
	name: string;
	source: string;
	markdown: string;
	text: string;
}> = [
	{
		name: "内側に空白",
		source: "前 %% SECRET %% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "内側だけに空白が続けて2つ",
		source: "前%% SECRET %%中%% SECRET %%後",
		markdown: "前中後",
		text: "前中後",
	},
	{
		name: "複数行",
		source: "前\n\n%%\nSECRET\nSECRET\n%%\n\n後",
		markdown: "前\n\n\n\n後",
		text: "前後",
	},
	{
		name: "複数段落",
		source:
			"前\n\n%%\nSECRET\n\n- SECRET %%SECRET%% SECRET\n\n```js\nSECRET %% 1\n```\n\n%%\n\n後",
		markdown: "前\n\n\n\n後",
		text: "前後",
	},
	{
		name: "段落の途中から次の段落まで",
		source: "前 %%SECRET\n\nSECRET%% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "2行にまたがる文",
		source: "前 %%SECRET\nSECRET%% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "複数段落のコメントに挟まれた本文",
		source:
			"%%\nSECRET\n\nSECRET\n%%\n\n前\n\n%%\nSECRET\n\nSECRET\n%%\n後\n%%\nSECRET\n\nSECRET\n%%",
		markdown: "\n\n前\n\n\n後\n",
		text: "前後",
	},
	{
		name: "引用の中の複数段落",
		source: "> 前\n>\n> %%SECRET\n>\n> SECRET%%\n>\n> 後",
		markdown: "> 前\n>\n> \n>\n> 後",
		text: "前後",
	},
	{
		name: "脚注の本文だけ",
		source: "前[^1]後\n\n[^1]: %%SECRET%%",
		markdown: "前[^1]後\n\n[^1]: ",
		text: "前1後##脚注↩",
	},
	{
		name: "生 HTML の中",
		source: "<div>前 %%SECRET%% 後</div>",
		markdown: "<div>前  後</div>",
		text: "前後",
	},
	{
		name: "生 HTML の中の複数段落",
		source: "<div>\n前 %%SECRET\n\nSECRET%% 後\n</div>",
		markdown: "<div>\n前  後\n</div>",
		text: "前後",
	},
	{
		name: "生 HTML の中で行を占める",
		source:
			"<table>\n  <tr>\n    <td>前</td>\n    %%SECRET%% %%SECRET%%\n    <td>後</td>\n  </tr>\n</table>",
		markdown:
			"<table>\n  <tr>\n    <td>前</td>\n    <td>後</td>\n  </tr>\n</table>",
		text: "前後",
	},
	{
		name: "生 HTML の中で字下げした複数段落",
		source:
			"<table>\n  <tr>\n    <td>前</td>\n    %%SECRET\n\n    SECRET%%\n    <td>後</td>\n  </tr>\n</table>",
		markdown:
			"<table>\n  <tr>\n    <td>前</td>\n    <td>後</td>\n  </tr>\n</table>",
		text: "前後",
	},
	{
		name: "HTML コメントの中",
		source: "前\n\n<!-- %%SECRET%% -->\n\n後",
		markdown: "前\n\n<!--  -->\n\n後",
		text: "前後",
	},
	{
		name: "==強調== の途中から外まで",
		source: "==前 %%SECRET== SECRET%% 後",
		markdown: "==前  後",
		text: "==前後",
	},
	{
		name: "==強調== の外から途中まで",
		source: "前 %%SECRET ==SECRET%% 後==",
		markdown: "前  後==",
		text: "前後==",
	},
	{
		name: "URL で終わるコメントが続けて2つ",
		source:
			"前 %%SECRET https://example.com/a%% 中 %%SECRET https://example.com/b%% 後",
		markdown: "前  中  後",
		text: "前中後",
	},
	{
		name: "URL で終わるコメントのすぐ後ろのコードとコメント",
		source: "前 %%SECRET https://example.com/a%%`%%中%%`%%SECRET%% 後",
		markdown: "前 `%%中%%` 後",
		text: "前%%中%%後",
	},
	{
		name: "URL の後ろに空白なしで続くコメント",
		source: "前 https://example.com/a。%%SECRET 秘密%% 後",
		markdown: "前 https://example.com/a。 後",
		text: "前https://example.com/a。後",
	},
	{
		name: "www. で始まる URL の後ろに空白なしで続くコメント",
		source: "前 www.example.com。%%SECRET 秘密%% 後",
		markdown: "前 www.example.com。 後",
		text: "前www.example.com。後",
	},
	{
		name: "URL に直接続くコメント",
		source: "前 https://example.com/a%%SECRET 秘密%% 後",
		markdown: "前 https://example.com/a 後",
		text: "前https://example.com/a後",
	},
	{
		name: "%% を含む URL と同じ段落",
		source: "前 %%SECRET%% https://example.com/%%b%%c 後",
		markdown: "前  https://example.com/%%b%%c 後",
		text: "前https://example.com/%%b%%c後",
	},
	{
		name: "表示する %% と同じ段落",
		source: "前 \\%% 中 %%SECRET%% 後",
		markdown: "前 \\%% 中  後",
		text: "前%%中後",
	},
	{
		name: "表示する %% と同じ段落で、URL で終わる",
		source: "前 \\%% 中 %%SECRET https://example.com/a%% 後",
		markdown: "前 \\%% 中  後",
		text: "前%%中後",
	},
	{
		name: "表示する %% に続く複数段落",
		source: "\\%% 前 %%SECRET\n\nSECRET%%\n\n\\%%後%%",
		markdown: "\\%% 前 \n\n\\%%後%%",
		text: "%%前%%後%%",
	},
	{
		name: "表示する %% の次の段落から始まる複数段落",
		source: "\\%% 前\n\n%%SECRET\n\nSECRET%%\n\n\\%%後%%",
		markdown: "\\%% 前\n\n\n\n\\%%後%%",
		text: "%%前%%後%%",
	},
	{
		name: "表示する %% に直接続く複数段落",
		source:
			"\\%%前\\%%%%SECRET\n\nSECRET%% 中 %%SECRET https://example.com/a%% 後",
		markdown: "\\%%前\\%% 中  後",
		text: "%%前%%中後",
	},
	{
		name: "表示する %% と %% を含む URL に挟まれた段落",
		source: "\\%% 前\n\n%%SECRET%% 中 https://example.com/%%b 後",
		markdown: "\\%% 前\n\n 中 https://example.com/%%b 後",
		text: "%%前中https://example.com/%%b後",
	},
	{
		name: "表示する %% を説明するコメント",
		source: "前 \\%% 中。%%SECRET: \\%% SECRET%% 後",
		markdown: "前 \\%% 中。 後",
		text: "前%%中。後",
	},
	{
		name: "表示する %%…%% とコメントが空白なしで続く段落",
		source: "\\%%前%%と%%SECRET%%",
		markdown: "\\%%前%%と",
		text: "%%前%%と",
	},
	{
		name: "表示する %%…%% とコメントが続く段落の次にもコメントがある",
		source: "\\%%前%%と%%SECRET\nSECRET%%\n\n中 %%SECRET%% \\%%後%%",
		markdown: "\\%%前%%と\n\n中  \\%%後%%",
		text: "%%前%%と中%%後%%",
	},
	{
		name: "表示する %%…%% の直後のコメント",
		source: "\\%%前%%%%SECRET%% 後",
		markdown: "\\%%前%% 後",
		text: "%%前%%後",
	},
	{
		name: "閉じ忘れとコメントがすべて空白なしで続く",
		source: "前 %%閉じ忘れ%%SECRET%%%% SECRET %% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "表示する %% と閉じ忘れの間の段落にある、内側に空白のあるコメント",
		source: "\\%% 前\n\n%% SECRET %% 中\n\n後 %%閉じ忘れ",
		markdown: "\\%% 前\n\n 中\n\n後 %%閉じ忘れ",
		text: "%%前中後%%閉じ忘れ",
	},
	{
		name: "閉じ忘れの後ろに続く、内側に空白のあるコメント",
		source: "前 %%閉じ忘れ %%SECRET\nSECRET%% %% SECRET %% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "表示する %% と閉じ忘れが離れた段落にある",
		source: "\\%% 前。%%SECRET%%\n\n中\n\n後 %%閉じ忘れ",
		markdown: "\\%% 前。\n\n中\n\n後 %%閉じ忘れ",
		text: "%%前。中後%%閉じ忘れ",
	},
	{
		name: "相手のない %% と同じ段落",
		source: "- 前 100%% 中\n- 中 %%SECRET%%\n- 後",
		markdown: "- 前 100%% 中\n- 中 \n- 後",
		text: "前100%%中中後",
	},
	{
		name: "相手のない %% と、内側に空白のあるコメント",
		source: "前 100%% の %% SECRET %% 後",
		markdown: "前 100 後",
		text: "前100後",
	},
	{
		name: "閉じ忘れの後ろにある、%% だけの行で囲んだ複数段落",
		source: "前 %%閉じ忘れ\n\n中\n\n%%\nSECRET\n\nSECRET\n%%\n\n後",
		markdown: "前 %%閉じ忘れ\n\n中\n\n\n\n後",
		text: "前%%閉じ忘れ中後",
	},
	{
		name: "% のすぐ隣",
		source: "前80%%%SECRET%%中%%SECRET50%%%後",
		markdown: "前80%中後",
		text: "前80%中後",
	},
	{
		name: "BOM で始まる",
		source: "\uFEFF前 %%SECRET%% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "通貨の $ と同じ段落",
		source: "前 %%SECRET $5%% 中 $6 後",
		markdown: "前  中 $6 後",
		text: "前中$6後",
	},
	{
		name: "表示する %%…%% と離れた段落",
		source: "\\%%前%%\n\n%%SECRET%% 中\n\n\\%%後\\%%%%SECRET%%",
		markdown: "\\%%前%%\n\n 中\n\n\\%%後\\%%",
		text: "%%前%%中%%後%%",
	},
	{
		name: "表示する %% と相手のない %% の間",
		source: "\\%% は記号。%%SECRET%% 後 100%%中",
		markdown: "\\%% は記号。 後 100%%中",
		text: "%%は記号。後100%%中",
	},
	{
		name: "空白なしで文が続く、表示する %% と相手のない %% の間",
		source: "\\%%は記号。%%SECRET%% 後 100%%中",
		markdown: "\\%%は記号。 後 100%%中",
		text: "%%は記号。後100%%中",
	},
	{
		name: "表示する %% と相手のない %% に挟まれたリスト項目",
		source: "- \\%% は記号\n- 前 %%SECRET%%\n- 後 100%%中",
		markdown: "- \\%% は記号\n- 前 \n- 後 100%%中",
		text: "%%は記号前後100%%中",
	},
	{
		name: "表示する %%…%% と、離れた段落の相手のない %% の間",
		source: "\\%%前%% と中。%%SECRET%%\n\n後 100%%中",
		markdown: "\\%%前%% と中。\n\n後 100%%中",
		text: "%%前%%と中。後100%%中",
	},
	{
		name: "空白なしで文が続く、表示する %%…%% と、離れた段落の相手のない %% の間",
		source: "\\%%前%%と中。%%SECRET%%\n\n後 100%%中",
		markdown: "\\%%前%%と中。\n\n後 100%%中",
		text: "%%前%%と中。後100%%中",
	},
	{
		name: "表示する %% に続く、内側に空白のあるコメントと、離れた段落の相手のない %%",
		source: "\\%% は記号。%% SECRET %%\n\n後 100%%中",
		markdown: "\\%% は記号。\n\n後 100%%中",
		text: "%%は記号。後100%%中",
	},
	{
		name: "空白なしで文が続く、表示する %% の後ろの、内側に空白のあるコメントと、離れた段落の相手のない %%",
		source: "\\%%は記号。%% SECRET %%\n\n後 100%%中",
		markdown: "\\%%は記号。\n\n後 100%%中",
		text: "%%は記号。後100%%中",
	},
	{
		name: "表示する %% と、表示する %%…%% の間にある、内側に空白のあるコメント",
		source: "\\%% は記号。%% SECRET %%中 \\%%後%% と書く",
		markdown: "\\%% は記号。中 \\%%後%% と書く",
		text: "%%は記号。中%%後%%と書く",
	},
	{
		name: "空白なしで文が続く、表示する %% と同じ段落から始まる複数段落",
		source: "\\%%は記号。%%SECRET\n\nSECRET%% 後",
		markdown: "\\%%は記号。 後",
		text: "%%は記号。後",
	},
	{
		name: "表示する %%…%% と同じ段落から始まる複数段落",
		source: "\\%%前%%と中。%%SECRET\n\nSECRET%% 後",
		markdown: "\\%%前%%と中。 後",
		text: "%%前%%と中。後",
	},
	{
		name: "空白なしで文が続く、表示する %% の後ろにコメントが2つ",
		source: "\\%%は記号。%%SECRET%%と%%SECRET%% 後",
		markdown: "\\%%は記号。と 後",
		text: "%%は記号。と後",
	},
	{
		name: "表示する %% の次の段落で、文に直接続き、内側に空白がある",
		source: "\\%%は記号\n\n前%% SECRET %%",
		markdown: "\\%%は記号\n\n前",
		text: "%%は記号前",
	},
	{
		name: "表示する %% と同じ行の終わりから始まる複数段落",
		source: "\\%%は記号。%%\nSECRET\n\nSECRET\n%%\n\n後",
		markdown: "\\%%は記号。\n\n後",
		text: "%%は記号。後",
	},
	{
		name: "表示する %%…%% と同じ行の終わりから始まる複数段落",
		source: "\\%%前%%と中。%%\nSECRET\n\nSECRET\n%%\n\n後",
		markdown: "\\%%前%%と中。\n\n後",
		text: "%%前%%と中。後",
	},
	{
		name: "空白なしで文が続く、表示する %% の後ろに、くっついたコメントが2つ",
		source: "\\%%は記号。%% SECRET %%%%SECRET https://example.com/a%% 後",
		markdown: "\\%%は記号。 後",
		text: "%%は記号。後",
	},
	{
		name: "内側に空白のある、表示する %%…%% と同じ段落",
		source: "\\%% 前 %%と中。%%SECRET%%",
		markdown: "\\%% 前 %%と中。",
		text: "%%前%%と中。",
	},
	{
		name: "内側に空白のある、表示する %%…%% より前の段落にある複数段落",
		source: "%%SECRET\n\nSECRET%%\n\n前\n\n\\%% 中 %%と後",
		markdown: "\n\n前\n\n\\%% 中 %%と後",
		text: "前%%中%%と後",
	},
	{
		name: "表示する %%…%% と同じ行の終わりから始まる複数行",
		source: "\\%%前%%と中。%%\nSECRET\n%%",
		markdown: "\\%%前%%と中。",
		text: "%%前%%と中。",
	},
	{
		name: "同じ行で本文を挟む、2つの複数段落",
		source: "%%SECRET\n\nSECRET%%前 %%SECRET\n\nSECRET%%",
		markdown: "前 ",
		text: "前",
	},
	{
		name: "URL で終わり、表示する %%…%% がすぐ続く",
		source: "%%SECRET https://example.com/a%%\\%%前\\%%",
		markdown: "\\%%前\\%%",
		text: "%%前%%",
	},
	{
		name: "複数段落で、表示する %%…%% がすぐ続く",
		source: "\\%%は記号。%%SECRET\n\nSECRET%%\\%%後%%",
		markdown: "\\%%は記号。\\%%後%%",
		text: "%%は記号。%%後%%",
	},
	{
		name: "表示する %%…%% の直後から、次の表示する %%…%% の直前まで続く2つ",
		source: "\\%%前\\%%%%SECRET https://example.com/a%%%% SECRET %%\\%%後%%",
		markdown: "\\%%前\\%%\\%%後%%",
		text: "%%前%%%%後%%",
	},
	{
		name: "表示する %%…%% の直後にあり、URL で終わる",
		source: "\\%%前%%%%SECRET https://example.com/a%%\\%%後\\%%",
		markdown: "\\%%前%%\\%%後\\%%",
		text: "%%前%%%%後%%",
	},
	{
		name: "別のコメントの後ろにあり、始まりの側だけに空白がある",
		source: "前。%%SECRET%%中。%% SECRET%%",
		markdown: "前。中。",
		text: "前。中。",
	},
	{
		name: "リストの行末から始まり、別の項目にもコメントがある",
		source: "- 前 %%SECRET%%\n- 中 %%\n  SECRET%%\n- 後",
		markdown: "- 前 \n- 中 \n- 後",
		text: "前中後",
	},
	{
		name: "%% を1つ含む字下げのコードより前の段落",
		source: "\\%%は記号。%%SECRET%%\n\n    %% 中\n\n後",
		markdown: "\\%%は記号。\n\n    %% 中\n\n後",
		text: "%%は記号。%%中後",
	},
	{
		name: "2つの、表示する %%…%% に挟まれている",
		source: "\\%%前%%。%%SECRET%%\\%%後%%",
		markdown: "\\%%前%%。\\%%後%%",
		text: "%%前%%。%%後%%",
	},
	{
		name: "2つの、表示する %%…%% に挟まれていて、内側に空白がある",
		source: "\\%%前%% %% SECRET %%\\%%後%%",
		markdown: "\\%%前%% \\%%後%%",
		text: "%%前%%%%後%%",
	},
	{
		name: "表示する %% と、表示する %%…%% に挟まれた2行",
		source: "\\%% 前 %%SECRET\nSECRET%%\\%%後%%",
		markdown: "\\%% 前 \\%%後%%",
		text: "%%前%%後%%",
	},
	{
		name: "表示する %%…%% と相手のない %% の間で、後ろに文が直接続く",
		source: "\\%%前%% と書く。%%SECRET%%中\n\n後 100%%です",
		markdown: "\\%%前%% と書く。中\n\n後 100%%です",
		text: "%%前%%と書く。中後100%%です",
	},
	{
		name: "URL で終わる複数段落",
		source: "前 %%SECRET\n\nSECRET https://example.com/a%% 後",
		markdown: "前  後",
		text: "前後",
	},
	{
		name: "閉じ忘れと離れた段落",
		source: "%%SECRET%% 前 %%SECRET%%\n\n後 %%閉じ忘れ",
		markdown: " 前 \n\n後 %%閉じ忘れ",
		text: "前後%%閉じ忘れ",
	},
];

for (const { name, source, markdown, text } of commentCases) {
	test(`Obsidian コメントを HTML に出さない: ${name}`, async () => {
		const { code } = await offlineProcessor.render(source);

		assert.doesNotMatch(code, /SECRET/);
		assert.equal(visibleText(code), text);
	});

	test(`Obsidian コメントを .md に出さない: ${name}`, () => {
		assert.equal(stripObsidianComments(source), markdown);
	});
}

test("Obsidian コメントを画像の代替テキストに出さない", async () => {
	const source = "前 ![図%%SECRET%%](https://example.com/a.png) 後";
	const { code } = await offlineProcessor.render(source);

	assert.match(code, /alt="図"/);
	assert.equal(
		stripObsidianComments(source),
		"前 ![図](https://example.com/a.png) 後",
	);
});

test("Obsidian コメントを消しても、強調と段落の区切りを変えない", async () => {
	const cases: Array<[source: string, html: string]> = [
		["**前 %%SECRET%%** 後", "<p><strong>前 </strong> 後</p>"],
		["==前 %%SECRET%%== 後", "<p><mark>前 </mark> 後</p>"],
		["前\n%%SECRET%%\n後", "<p>前\n\n後</p>"],
		["- 前\n  %%SECRET%%\n- 後", "<ul>\n<li>前\n</li>\n<li>後</li>\n</ul>"],
	];

	for (const [source, expected] of cases) {
		assert.equal((await offlineProcessor.render(source)).code, expected);
	}

	for (const link of [
		"[前](https://example.com/a)",
		"[前](<https://example.com/a>)",
		"<https://example.com/a>",
		"`https://example.com/a`",
		"[https://example.com/a](https://example.com/a)",
	]) {
		const { code } = await offlineProcessor.render(
			`${link}、**%%SECRET%% 中** 後`,
		);
		assert.match(code, /<strong> 中<\/strong> 後/, link);
	}
});

test("Obsidian コメントを数式の注釈に出さない", async () => {
	const source = "$$\na = b %%SECRET%%\n$$";
	const { code } = await offlineProcessor.render(source);

	assert.match(code, /a = b/);
	assert.doesNotMatch(code, /SECRET/);
	assert.equal(stripObsidianComments(source), "$$\na = b \n$$");
});

test("コメントではない %% は HTML と .md の両方で変えない", async () => {
	const protectedSources: Array<[source: string, html: RegExp]> = [
		["```md\n%% a %%\n\n%%\n```", /%% a %%[\s\S]*%%/],
		["前\n\n    %% a %%", /%% a %%/],
		["前 `%% a %%` 後", /<code>%% a %%<\/code>/],
		["<pre><code>%% a %%</code></pre>", /<code>%% a %%<\/code>/],
		["前 \\%%a\\%% と \\%%b%% と \\%%c%% 後", /%%a%% と %%b%% と %%c%%/],
		["\\%%a%%\n\n中\n\n\\%%b%%", /%%a%%[\s\S]*中[\s\S]*%%b%%/],
		["<div>\\%%a%% 後</div>", /%%a%% 後/],
		[
			"前 [a](https://example.com/%%b%%c) 後",
			/href="https:\/\/example\.com\/%25%25b%25%25c"/,
		],
		[
			"前 <https://example.com/%%b%%c> 後",
			/href="https:\/\/example\.com\/%25%25b%25%25c"/,
		],
		[
			"前 https://example.com/%%b%%c 後",
			/href="https:\/\/example\.com\/%25%25b%25%25c"/,
		],
		[
			"前 [a][b] 後\n\n[b]: https://example.com/%%b%%c",
			/href="https:\/\/example\.com\/%25%25b%25%25c"/,
		],
		[
			'<p><a href="https://example.com/%%b%%c">a</a></p>',
			/href="https:\/\/example\.com\/%%b%%c"/,
		],
		["$$\n%% 1\na = b\n%% 2\nc = d\n$$", /a = b[\s\S]*c = d/],
		["前 www.example.com/%%b%%c 後", />www\.example\.com\/%%b%%c</],
		[
			"前 https://example.com/%%b 後\n\n中 %%閉じ忘れ",
			/href="https:\/\/example\.com\/%25%25b"[\s\S]*中 %%閉じ忘れ/,
		],
		["前\n\n    a %% b\n\n中 %%閉じ忘れ", /a %% b[\s\S]*中 %%閉じ忘れ/],
		["前 %%閉じ忘れ\n\n中\n\n`%%` 後", /%%閉じ忘れ[\s\S]*中[\s\S]*%%/],
		[
			"\\%% a %%と書く\n\n中\n\n\\%% b %%と書く",
			/%% a %%と書く[\s\S]*中[\s\S]*%% b %%と書く/,
		],
		["前 \\%% a %% と中 \\%% b %% で後", /%% a %% と中 %% b %% で後/],
		["\\%%a%%や\\%%b%%と書く", /%%a%%や%%b%%と書く/],
		["- \\%%a%% 中\n- \\%% b %% 後", /%%a%% 中[\s\S]*%% b %% 後/],
		[
			"| a | b |\n| - | - |\n| \\%% c %% | d |\n| \\%% e %% | f |",
			/%% c %%<[\s\S]*d<[\s\S]*%% e %%<[\s\S]*f</,
		],
		["\\%%a%% と書く\n\n中\n\n%%閉じ忘れ", /%%a%%[\s\S]*中[\s\S]*%%閉じ忘れ/],
	];

	for (const [source, expected] of protectedSources) {
		const { code } = await offlineProcessor.render(source);

		assert.match(code, expected, source);
		assert.equal(stripObsidianComments(source), source);
	}
});
