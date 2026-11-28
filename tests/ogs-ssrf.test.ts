import assert from "node:assert/strict";
import { test } from "node:test";
import {
	assertSafePublicUrl,
	isPrivateOrReservedIp,
} from "../src/lib/satteri/embed-links/ogs";

test("isPrivateOrReservedIp rejects loopback, private, link-local, and metadata IPs", () => {
	for (const blocked of [
		"0.0.0.0",
		"10.0.0.1",
		"100.64.0.1",
		"127.0.0.1",
		"169.254.169.254",
		"172.16.0.1",
		"192.168.1.1",
		"224.0.0.1",
		"::",
		"::1",
		"::ffff:127.0.0.1",
		"::ffff:169.254.169.254",
		"::ffff:7f00:1",
		"fc00::1",
		"fd12:3456::1",
		"fe80::1",
		"ff02::1",
	]) {
		assert.equal(isPrivateOrReservedIp(blocked), true, `expected blocked: ${blocked}`);
	}

	for (const allowed of ["1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:2800:220:1:248:1893:25c8:1946"]) {
		assert.equal(isPrivateOrReservedIp(allowed), false, `expected allowed: ${allowed}`);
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
		assert.throws(() => assertSafePublicUrl(blocked), `expected throw: ${blocked}`);
	}

	assert.equal(
		assertSafePublicUrl("https://example.com/article").hostname,
		"example.com",
	);
});
