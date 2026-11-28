import assert from "node:assert/strict";
import type { lookup as dnsLookup } from "node:dns";
import { createServer } from "node:http";
import { connect as netConnect } from "node:net";
import { test } from "node:test";
import {
	assertSafePublicUrl,
	createSafeDispatcher,
	fetchOGP,
	isPrivateOrReservedIp,
} from "../src/lib/satteri/embed-links/ogs";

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

test("isPrivateOrReservedIp classifies IPv4 and normalized IPv6 IANA ranges consistently", () => {
	for (const blocked of [
		"0.0.0.0",
		"10.0.0.1",
		"100.64.0.1",
		"127.0.0.1",
		"169.254.169.254",
		"172.16.0.1",
		"192.0.0.1",
		"192.88.99.0",
		"192.88.99.1",
		"192.88.99.255",
		"192.168.1.1",
		"224.0.0.1",
		// IPv6 compressed and fully expanded equivalents
		"::",
		"0000:0000:0000:0000:0000:0000:0000:0000",
		"::1",
		"0:0:0:0:0:0:0:1",
		"0000:0000:0000:0000:0000:0000:0000:0001",
		// IPv4-mapped IPv6 (dotted, hex, expanded)
		"::ffff:127.0.0.1",
		"0:0:0:0:0:ffff:127.0.0.1",
		"0000:0000:0000:0000:0000:ffff:7f00:0001",
		"::ffff:169.254.169.254",
		"::ffff:192.88.99.1",
		"::ffff:7f00:1",
		// ULA, link-local, multicast, NAT64, 2001::/23 boundaries, documentation, 6to4
		"fc00::1",
		"fd12:3456::1",
		"fe80::1",
		"ff02::1",
		"64:ff9b::8.8.8.8",
		"2001::1",
		"2001:0:0:0:0:0:0:1",
		"2001:1ff:ffff:ffff:ffff:ffff:ffff:ffff",
		"2001:db8::1",
		"2001:0db8:0000:0000:0000:0000:0000:0001",
		"2002:c000:0201::1",
		"3fff::1",
	]) {
		assert.equal(
			isPrivateOrReservedIp(blocked),
			true,
			`expected blocked: ${blocked}`,
		);
	}

	for (const allowed of [
		"1.1.1.1",
		"8.8.8.8",
		"93.184.216.34",
		"192.88.98.255",
		"192.88.100.0",
		"2001:200::1",
		"2606:2800:220:1:248:1893:25c8:1946",
		"::ffff:93.184.216.34",
		"0:0:0:0:0:ffff:5db8:d822",
	]) {
		assert.equal(
			isPrivateOrReservedIp(allowed),
			false,
			`expected allowed: ${allowed}`,
		);
	}
});

test("assertSafePublicUrl blocks local hostnames, private IPs, and non-HTTP schemes", () => {
	for (const blocked of [
		"http://localhost:3000",
		"https://sub.localhost/test",
		"http://metadata.google.internal/",
		"http://169.254.169.254/latest/meta-data/",
		"http://127.0.0.1/",
		"http://[::1]/",
		"file:///etc/passwd",
	]) {
		assert.throws(
			() => assertSafePublicUrl(blocked),
			`expected throw: ${blocked}`,
		);
	}

	assert.equal(
		assertSafePublicUrl("https://example.com/article").hostname,
		"example.com",
	);
});

test("fetchOGP blocks DNS responses resolving to IPv4 and IPv6 loopback servers without connecting", async () => {
	let ipv4Hits = 0;
	const ipv4Server = await startLocalServer((_req, res) => {
		ipv4Hits += 1;
		res.writeHead(200, { "content-type": "text/html" });
		res.end(
			'<html><head><meta property="og:title" content="Secret IPv4"></head></html>',
		);
	}, "127.0.0.1");

	let ipv6Hits = 0;
	const ipv6Server = await startLocalServer((_req, res) => {
		ipv6Hits += 1;
		res.writeHead(200, { "content-type": "text/html" });
		res.end(
			'<html><head><meta property="og:title" content="Secret IPv6"></head></html>',
		);
	}, "::1");

	try {
		const cases = [
			{
				resolvedIp: "127.0.0.1",
				port: ipv4Server.port,
				getHits: () => ipv4Hits,
			},
			{
				resolvedIp: "0000:0000:0000:0000:0000:0000:0000:0001",
				port: ipv6Server.port,
				getHits: () => ipv6Hits,
			},
		];

		for (const { resolvedIp, port, getHits } of cases) {
			let lookupCalls = 0;
			const fakeLookup = ((
				_hostname: string,
				options: { all?: boolean } | number | undefined,
				cb: (...args: unknown[]) => void,
			) => {
				lookupCalls += 1;
				const family = resolvedIp.includes(":") ? 6 : 4;
				if (typeof options === "object" && options?.all) {
					cb(null, [{ address: resolvedIp, family }]);
				} else {
					cb(null, resolvedIp, family);
				}
			}) as unknown as typeof dnsLookup;

			const dispatcher = createSafeDispatcher({ lookup: fakeLookup });
			try {
				const ogp = await fetchOGP(`http://dns-rebinding.example:${port}/`, {
					dispatcher,
				});
				assert.equal(ogp.title, "");
				assert.ok(lookupCalls > 0, `expected lookup call for ${resolvedIp}`);
				assert.equal(getHits(), 0);
			} finally {
				await dispatcher.close();
			}
		}
	} finally {
		await Promise.all([ipv4Server.close(), ipv6Server.close()]);
	}
});

test("fetchOGP blocks IP-literal redirects and allows safe public redirects end-to-end", async () => {
	let protectedHits = 0;
	const protectedServer = await startLocalServer((_req, res) => {
		protectedHits += 1;
		res.writeHead(200, { "content-type": "text/html" });
		res.end(
			'<html><head><meta property="og:title" content="Secret"></head></html>',
		);
	}, "127.0.0.1");

	const publicTargetServer = await startLocalServer((_req, res) => {
		res.writeHead(200, { "content-type": "text/html" });
		res.end(
			'<html><head><meta property="og:title" content="Public Redirect Target"></head></html>',
		);
	}, "127.0.0.1");

	const redirectServer = await startLocalServer((req, res) => {
		if (req.url === "/to-ip") {
			res.writeHead(302, {
				location: `http://127.0.0.1:${protectedServer.port}/secret`,
			});
			res.end();
			return;
		}
		if (req.url === "/to-ipv6") {
			res.writeHead(302, {
				location: `http://[::1]:${protectedServer.port}/secret`,
			});
			res.end();
			return;
		}
		if (req.url === "/to-public") {
			res.writeHead(302, {
				location: `http://public-target.example:${publicTargetServer.port}/`,
			});
			res.end();
			return;
		}
		res.writeHead(200, { "content-type": "text/html" });
		res.end(
			'<html><head><meta property="og:title" content="Public Origin"></head></html>',
		);
	}, "127.0.0.1");

	// Resolve synthetic public hostnames to a public IP so mandatory DNS validation runs.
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
			assert.equal(connectOptions.resolvedIp, "93.184.216.34");
			const port = Number(connectOptions.port);
			const socket = netConnect({ host: "127.0.0.1", port });
			socket.once("connect", () => callback(null, socket));
			socket.once("error", (err) => callback(err, null));
		},
	});

	try {
		const blockedIpv4 = await fetchOGP(
			`http://public-origin.example:${redirectServer.port}/to-ip`,
			{ dispatcher },
		);
		assert.equal(blockedIpv4.title, "");
		assert.equal(protectedHits, 0);

		const blockedIpv6 = await fetchOGP(
			`http://public-origin.example:${redirectServer.port}/to-ipv6`,
			{ dispatcher },
		);
		assert.equal(blockedIpv6.title, "");
		assert.equal(protectedHits, 0);

		const directOk = await fetchOGP(
			`http://public-origin.example:${redirectServer.port}/`,
			{ dispatcher },
		);
		assert.equal(directOk.title, "Public Origin");

		const redirectOk = await fetchOGP(
			`http://public-origin.example:${redirectServer.port}/to-public`,
			{ dispatcher },
		);
		assert.equal(redirectOk.title, "Public Redirect Target");
	} finally {
		await dispatcher.close();
		await Promise.all([
			protectedServer.close(),
			publicTargetServer.close(),
			redirectServer.close(),
		]);
	}
});
