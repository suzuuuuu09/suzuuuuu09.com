import assert from "node:assert/strict";
import test from "node:test";
import { renderEmojiHtml } from "../src/lib/twemoji";

test("renderEmojiHtml escapes HTML characters while converting emoji", () => {
	const html = renderEmojiHtml(
		`🎉 <img src=x onerror="alert('xss')"> & <b>bold</b>`,
	);

	assert.ok(html !== null);
	assert.match(html, /<img class="emoji"[^>]+alt="🎉"/);
	assert.equal(html.match(/<img\b/g)?.length, 1);
	assert.ok(
		html.includes(
			"&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt; &amp; &lt;b&gt;bold&lt;/b&gt;",
		),
	);
});

test("renderEmojiHtml returns null when text contains no emoji", () => {
	assert.equal(renderEmojiHtml("<script>alert(1)</script> & plain text"), null);
});
