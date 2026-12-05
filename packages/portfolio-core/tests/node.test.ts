import assert from "node:assert/strict";
import type { lookup as dnsLookup } from "node:dns";
import { createServer } from "node:http";
import { connect as netConnect } from "node:net";
import { describe, test } from "node:test";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import {
	assertSafePublicUrl,
	createNodeUnifiedEmbedLinks,
	createSafeDispatcher,
	fetchOembedHtml,
	normalizeFaviconUrl,
	type SafeDispatcher,
	sanitizeOembedHtml,
} from "../src/node/index.ts";

async function startLocalServer(
	handler: Parameters<typeof createServer>[0],
	host = "127.0.0.1",
): Promise<{ port: number; close: () => Promise<void> }> {
	const server = createServer(handler);
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, host, () => resolve());
	});
	const address = server.address();
	if (!address || typeof address === "string") {
		throw new Error("Expected TCP server address");
	}
	return {
		port: address.port,
		close: () =>
			new Promise<void>((resolve, reject) => {
				server.close((err) => (err ? reject(err) : resolve()));
			}),
	};
}

describe("portfolio-core/node", () => {
	test("normalizeFaviconUrl resolves absolute, protocol-relative, and relative URLs", () => {
		assert.equal(
			normalizeFaviconUrl(
				"https://example.com/post",
				"https://static.example.com/favicon.png",
			),
			"https://static.example.com/favicon.png",
		);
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

	test("fetchOembedHtml blocks private/local targets and redirects to private IPs while allowing safe public JSON", async () => {
		let protectedHits = 0;
		const protectedServer = await startLocalServer((_req, res) => {
			protectedHits += 1;
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					html: '<iframe src="https://secret.example"></iframe>',
				}),
			);
		});

		const oembedServer = await startLocalServer((req, res) => {
			if (req.url === "/to-private") {
				res.writeHead(302, {
					location: `http://127.0.0.1:${protectedServer.port}/secret`,
				});
				res.end();
				return;
			}
			res.writeHead(200, { "content-type": "application/json" });
			res.end(
				JSON.stringify({
					html: '<iframe src="https://www.youtube.com/embed/abc"></iframe>',
				}),
			);
		});

		const fakePublicLookup = ((
			_hostname: string,
			options: { all?: boolean } | number | undefined,
			cb: (...args: unknown[]) => void,
		) => {
			if (typeof options === "object" && options?.all) {
				cb(null, [{ address: "93.184.216.34", family: 4 }]);
			} else {
				cb(null, "93.184.216.34", 4);
			}
		}) as unknown as typeof dnsLookup;

		const dispatcher = createSafeDispatcher({
			lookup: fakePublicLookup,
			dialValidated(connectOptions, callback) {
				const port = Number(connectOptions.port);
				const socket = netConnect({ host: "127.0.0.1", port });
				socket.once("connect", () => callback(null, socket));
				socket.once("error", (err) => callback(err, null));
			},
		});

		try {
			assert.equal(typeof dispatcher.dispatch, "function");
			assert.equal(
				await fetchOembedHtml(
					`http://127.0.0.1:${protectedServer.port}/secret`,
				),
				null,
			);
			assert.equal(await fetchOembedHtml("http://localhost:3000/oembed"), null);
			assert.equal(await fetchOembedHtml("file:///etc/passwd"), null);
			assert.equal(protectedHits, 0);

			assert.equal(
				await fetchOembedHtml(
					`http://public-oembed.example:${oembedServer.port}/to-private`,
					{ dispatcher },
				),
				null,
			);
			assert.equal(protectedHits, 0);

			assert.equal(
				await fetchOembedHtml(
					`http://public-oembed.example:${oembedServer.port}/ok`,
					{ dispatcher },
				),
				'<iframe src="https://www.youtube.com/embed/abc"></iframe>',
			);
		} finally {
			await dispatcher.close();
			await Promise.all([protectedServer.close(), oembedServer.close()]);
		}
	});

	test("fetchOembedHtml works with a custom SafeDispatcher implementing dispatch", async () => {
		let dispatchCalls = 0;
		const dispatcher: SafeDispatcher = {
			dispatch(_options, handler) {
				dispatchCalls += 1;
				handler.onConnect?.(() => {});
				handler.onHeaders?.(
					200,
					[Buffer.from("content-type"), Buffer.from("application/json")],
					() => {},
					"OK",
				);
				handler.onData?.(
					Buffer.from(
						JSON.stringify({
							html: '<iframe src="https://www.youtube.com/embed/custom"></iframe>',
						}),
					),
				);
				handler.onComplete?.(null);
				return true;
			},
			async close() {},
			async destroy(_err?: Error | null) {},
		};

		const html = await fetchOembedHtml("https://example.com/oembed", {
			dispatcher,
		});
		assert.equal(dispatchCalls, 1);
		assert.equal(
			html,
			'<iframe src="https://www.youtube.com/embed/custom"></iframe>',
		);
	});
});
