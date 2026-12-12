import assert from "node:assert/strict";
import { test } from "node:test";
import {
	createUnifiedWikiLinks,
	isSafeWikiUrl,
} from "@suzuuuuu09/portfolio-core/markdown";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { R2_URL } from "../src/consts/base";

const unifiedWikiLinks = createUnifiedWikiLinks({ baseUrl: R2_URL });

test("isSafeWikiUrl rejects unsafe schemes, backslash protocol-relative URLs, and control characters", () => {
	for (const unsafe of [
		"",
		"   ",
		"javascript:alert(1)",
		"DATA:text/html,hi",
		"//evil.com/a",
		"\\\\evil.example/a",
		"/\\/evil.example/a",
		"\\/evil.example/a",
		"\\evil.example",
		"\u0000 javascript:alert(1)",
		"\u0001 javascript:alert(1)",
		"\tjavascript:alert(1)",
	]) {
		assert.equal(
			isSafeWikiUrl(unsafe),
			false,
			`expected unsafe: ${JSON.stringify(unsafe)}`,
		);
	}

	for (const safe of [
		"target",
		"/blog/post",
		"./relative",
		"#heading",
		"https://example.com/path",
		"http://example.com",
	]) {
		assert.equal(isSafeWikiUrl(safe), true, `expected safe: ${safe}`);
	}
});

test("converts wiki media references and internal links in Unified", async () => {
	const file = await unified()
		.use(remarkParse)
		.use(unifiedWikiLinks)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true })
		.process(
			'Before ![[photo.webp|320x180]] and ![[clip.mp4]] and [[target|Target]] and ![[single.webp|160]].\n\n![[a&"b.webp]]',
		);
	const html = String(file);

	assert.match(
		html,
		/<img src="https:\/\/content\.suzuuuuu09\.com\/assets\/photo\.webp" alt="photo\.webp" loading="lazy" decoding="async" width="320" height="180"/,
	);
	assert.match(
		html,
		/<video src="https:\/\/content\.suzuuuuu09\.com\/assets\/clip\.mp4" controls width="100%" alt="clip\.mp4"><\/video>/,
	);
	assert.match(
		html,
		/<img src="https:\/\/content\.suzuuuuu09\.com\/assets\/single\.webp" alt="single\.webp" loading="lazy" decoding="async" width="160" sizes=/,
	);
	assert.match(html, /<a href="target">Target<\/a>/);
	assert.match(
		html,
		/src="https:\/\/content\.suzuuuuu09\.com\/assets\/a&amp;&quot;b\.webp" alt="a&amp;&quot;b\.webp"/,
	);
});

test("falls back to plain text for unsafe URL schemes, protocol-relative URLs, and control-character bypasses", async () => {
	const file = await unified()
		.use(remarkParse)
		.use(unifiedWikiLinks)
		.use(remarkRehype, { allowDangerousHtml: true })
		.use(rehypeStringify, { allowDangerousHtml: true })
		.process(
			[
				"[[javascript:alert(1)|Click]]",
				"[[DATA:text/html,hi|Data]]",
				"[[//evil.com|Proto]]",
				"[[\\\\\\\\evil.example|Backslash]]",
				"[[/\\\\/evil.example|Mixed]]",
				"[[\u0001 javascript:alert(1)|Ctrl]]",
				"![[javascript:alert(1)]]",
				"![[javascript:alert(1).png]]",
				"![[javascript:alert(1).mp4]]",
				"![[//evil.com/a.webp]]",
				"![[\\\\\\\\evil.example/a.webp]]",
				"![[data:image/svg+xml,foo]]",
			].join(" "),
		);
	const html = String(file);

	assert.equal(html.includes("<a "), false);
	assert.equal(html.includes("<img "), false);
	assert.equal(html.includes("<video "), false);
	assert.ok(html.includes("Click"));
	assert.ok(html.includes("Data"));
	assert.ok(html.includes("Proto"));
	assert.ok(html.includes("Backslash"));
	assert.ok(html.includes("Mixed"));
	assert.ok(html.includes("Ctrl"));
});
