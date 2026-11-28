import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import { setTimeout } from "node:timers/promises";
import ogs from "open-graph-scraper";
import {
	Agent,
	buildConnector,
	type Dispatcher,
	errors,
	interceptors,
} from "undici";

const OGP_REQUEST_TIMEOUT_SECONDS = 5;
const OGP_RETRY_DELAY_MS = 1_000;
const OGP_MAX_ATTEMPTS = 2;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isPrivateIpv4(ip: string): boolean {
	const parts = ip.split(".").map(Number);
	if (
		parts.length !== 4 ||
		parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
	) {
		return true;
	}
	const [a, b, c] = parts;
	return (
		a === 0 || // 0.0.0.0/8 ("This network")
		a === 10 || // 10.0.0.0/8 (Private-Use)
		(a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (Shared Address Space)
		a === 127 || // 127.0.0.0/8 (Loopback)
		(a === 169 && b === 254) || // 169.254.0.0/16 (Link Local / Metadata)
		(a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 (Private-Use)
		(a === 192 && b === 0 && (c === 0 || c === 2)) || // 192.0.0.0/24, 192.0.2.0/24
		(a === 192 && b === 88 && c === 99) || // 192.88.99.0/24 (Deprecated 6to4 Relay Anycast)
		(a === 192 && b === 168) || // 192.168.0.0/16 (Private-Use)
		(a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 (Benchmarking)
		(a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 (TEST-NET-2)
		(a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 (TEST-NET-3)
		a >= 224 // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast)
	);
}

function parseIpv6ToBigInt(rawIp: string): bigint | null {
	let ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
	if (isIP(ip) !== 6) return null;

	// Normalize embedded IPv4 tail (e.g. ::ffff:127.0.0.1 or 0:0:0:0:0:ffff:127.0.0.1)
	const lastColon = ip.lastIndexOf(":");
	const tail = lastColon >= 0 ? ip.slice(lastColon + 1) : "";
	if (tail.includes(".")) {
		const parts = tail.split(".").map(Number);
		if (
			parts.length !== 4 ||
			parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
		) {
			return null;
		}
		const high = ((parts[0] << 8) | parts[1]).toString(16);
		const low = ((parts[2] << 8) | parts[3]).toString(16);
		ip = `${ip.slice(0, lastColon)}:${high}:${low}`;
	}

	const halves = ip.split("::");
	if (halves.length > 2) return null;

	const left = halves[0] ? halves[0].split(":") : [];
	const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
	const missing = 8 - (left.length + right.length);
	if (halves.length === 1 && missing !== 0) return null;
	if (halves.length === 2 && missing < 0) return null;

	const groups = [
		...left,
		...Array.from({ length: missing }, () => "0"),
		...right,
	];
	if (groups.length !== 8) return null;

	let value = 0n;
	for (const group of groups) {
		if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
		value = (value << 16n) | BigInt(Number.parseInt(group, 16));
	}
	return value;
}

function inIpv6Cidr(
	value: bigint,
	prefixHex: string,
	prefixLen: number,
): boolean {
	const prefix = parseIpv6ToBigInt(prefixHex);
	if (prefix === null) return false;
	const shift = BigInt(128 - prefixLen);
	return value >> shift === prefix >> shift;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
	const value = parseIpv6ToBigInt(ip);
	if (value === null) return true;

	// IPv4-mapped IPv6 (::ffff:0:0/96): delegate to IPv4 classification
	if (inIpv6Cidr(value, "::ffff:0:0", 96)) {
		const v4 = Number(value & 0xffffffffn);
		const ipv4 = `${(v4 >>> 24) & 0xff}.${(v4 >>> 16) & 0xff}.${(v4 >>> 8) & 0xff}.${v4 & 0xff}`;
		return isPrivateIpv4(ipv4);
	}

	// Only global unicast (2000::/3) is potentially reachable on the public internet.
	// This excludes ::/128, ::1/128, ::ffff:0:0:0/96, 64:ff9b::/96, 100::/64,
	// fc00::/7 (ULA), fe80::/10 (link-local), ff00::/8 (multicast), etc.
	if (!inIpv6Cidr(value, "2000::", 3)) {
		return true;
	}

	// Exclude IANA special-purpose / non-global ranges within 2000::/3:
	// - 2001::/23 (IETF Protocol Assignments; Globally Reachable = False by default)
	// - 2001:db8::/32 (Documentation)
	// - 2002::/16 (6to4)
	// - 3fff::/20 (Documentation, RFC 9637)
	return (
		inIpv6Cidr(value, "2001::", 23) ||
		inIpv6Cidr(value, "2001:db8::", 32) ||
		inIpv6Cidr(value, "2002::", 16) ||
		inIpv6Cidr(value, "3fff::", 20)
	);
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
	const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
	const family = isIP(ip);
	if (family === 4) return isPrivateIpv4(ip);
	if (family === 6) return isPrivateOrReservedIpv6(ip);
	return true;
}

function normalizeHost(hostname: string): string {
	return hostname
		.trim()
		.replace(/^\[|\]$/g, "")
		.replace(/\.+$/, "")
		.toLowerCase();
}

function isLocalHostname(host: string): boolean {
	return (
		!host ||
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.endsWith(".local") ||
		host.endsWith(".internal")
	);
}

export function assertSafePublicUrl(rawUrl: string): URL {
	const parsed = new URL(rawUrl);
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error("Blocked non-HTTP(S) URL");
	}

	const host = normalizeHost(parsed.hostname);
	if (isLocalHostname(host)) {
		throw new Error("Blocked private or local hostname");
	}

	if (isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
		throw new Error("Blocked private or reserved IP address");
	}

	return parsed;
}

export interface SafeDispatcherOptions {
	lookup?: typeof dnsLookup;
	/**
	 * Optional socket dialer invoked ONLY after hostname, IP-literal, and DNS
	 * validation have all succeeded (primarily for isolated local tests).
	 */
	dialValidated?: (
		options: Parameters<buildConnector.connector>[0] & { resolvedIp: string },
		callback: Parameters<buildConnector.connector>[1],
	) => void;
}

export function createSafeDispatcher(
	options: SafeDispatcherOptions = {},
): Dispatcher {
	const lookupImpl = options.lookup ?? dnsLookup;
	const safeLookup: typeof dnsLookup = ((
		hostname: string,
		lookupOptions: Parameters<typeof dnsLookup>[1],
		callback: Parameters<typeof dnsLookup>[2],
	) => {
		lookupImpl(hostname, lookupOptions as never, (err, address, family) => {
			if (err) {
				(callback as (...args: unknown[]) => void)(err, address, family);
				return;
			}
			const resolved = Array.isArray(address)
				? address.map((entry) => entry.address)
				: [address];
			if (
				resolved.length === 0 ||
				resolved.some((ip) => isPrivateOrReservedIp(ip))
			) {
				(callback as (...args: unknown[]) => void)(
					new Error("Blocked private or reserved IP address"),
					address,
					family,
				);
				return;
			}
			(callback as (...args: unknown[]) => void)(null, address, family);
		});
	}) as typeof dnsLookup;

	const defaultConnect = buildConnector({ lookup: safeLookup });
	const dialValidated = options.dialValidated;

	const safeAgent = new Agent({
		connect(connectOptions, callback) {
			const host = normalizeHost(connectOptions.hostname);
			if (isLocalHostname(host)) {
				callback(new Error("Blocked private or local hostname"), null);
				return;
			}
			const ipFamily = isIP(host);
			if (ipFamily !== 0) {
				if (isPrivateOrReservedIp(host)) {
					callback(new Error("Blocked private or reserved IP address"), null);
					return;
				}
				if (dialValidated) {
					dialValidated({ ...connectOptions, resolvedIp: host }, callback);
					return;
				}
				defaultConnect(connectOptions, callback);
				return;
			}

			if (dialValidated) {
				safeLookup(host, { all: false }, (err, address) => {
					if (err || !address) {
						callback(
							err ?? new Error("Blocked private or reserved IP address"),
							null,
						);
						return;
					}
					dialValidated({ ...connectOptions, resolvedIp: address }, callback);
				});
				return;
			}

			defaultConnect(connectOptions, callback);
		},
	});

	// Keep HTTP status available even when the error response isn't HTML.
	return safeAgent.compose(interceptors.responseError());
}

const defaultDispatcher = createSafeDispatcher();

function getOgpError(error: unknown): Error | undefined {
	if (
		error &&
		typeof error === "object" &&
		"result" in error &&
		error.result &&
		typeof error.result === "object" &&
		"errorDetails" in error.result &&
		error.result.errorDetails instanceof Error
	) {
		return error.result.errorDetails;
	}

	return error instanceof Error ? error : undefined;
}

const SAFE_ERROR_MESSAGES = new Set([
	"Invalid URL",
	"Must scrape an HTML page",
	"Blocked non-HTTP(S) URL",
	"Blocked private or local hostname",
	"Blocked private or reserved IP address",
]);

function getSafeFailureReason(cause: Error | undefined): string {
	let current: unknown = cause;
	for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
		switch (current.message) {
			case "Page must return a header content-type with text/":
				return "unsupported content type";
			case "Page not found":
				return "page unavailable or empty";
		}
		if (SAFE_ERROR_MESSAGES.has(current.message)) {
			return current.message;
		}
		current = "cause" in current ? current.cause : undefined;
	}

	if (
		cause &&
		"code" in cause &&
		typeof cause.code === "string" &&
		/^(?:E[A-Z0-9_]+|UND_ERR_[A-Z0-9_]+)$/.test(cause.code)
	) {
		return cause.code;
	}

	return "scrape failed";
}

/**
 * faviconのURLを正規化する
 */
export function normalizeFaviconUrl(url: string, favicon: string): string {
	if (!favicon || favicon === "") return "";

	try {
		// 既に完全なURLの場合
		if (/^https?:\/\//.test(favicon)) {
			return favicon;
		}

		// 相対パスの場合
		const baseUrl = new URL(url);
		if (favicon.startsWith("//")) {
			return `${baseUrl.protocol}${favicon}`;
		} else if (favicon.startsWith("/")) {
			return `${baseUrl.origin}${favicon}`;
		} else {
			return `${baseUrl.origin}/${favicon}`;
		}
	} catch {
		return "";
	}
}

// open-graph-scraperでOGP情報を取得する
export async function fetchOGP(
	url: string,
	{ dispatcher = defaultDispatcher }: { dispatcher?: Dispatcher } = {},
) {
	let fallbackSiteName = "";
	try {
		fallbackSiteName = assertSafePublicUrl(url).hostname;
	} catch (error) {
		const reason = getSafeFailureReason(
			error instanceof Error ? error : undefined,
		);
		console.warn(`[OGP] blocked request: ${reason}`);
		return {
			title: "",
			description: "",
			image: "",
			site_name: "",
			favicon: "",
		};
	}

	const options = {
		url,
		timeout: OGP_REQUEST_TIMEOUT_SECONDS,
		fetchOptions: { dispatcher },
	};

	for (let attempt = 1; attempt <= OGP_MAX_ATTEMPTS; attempt++) {
		try {
			const { result } = await ogs(options);

			return {
				title: result.ogTitle || result.twitterTitle || "",
				description: result.ogDescription || result.twitterDescription || "",
				image: result.ogImage?.[0]?.url || result.twitterImage?.[0]?.url || "",
				site_name: result.ogSiteName || fallbackSiteName,
				favicon: normalizeFaviconUrl(url, result.favicon || ""),
			};
		} catch (error) {
			const cause = getOgpError(error);
			const status =
				cause instanceof errors.ResponseError ? cause.statusCode : 0;
			const timedOut =
				cause?.name === "TimeoutError" ||
				cause?.message === "The operation was aborted due to timeout";

			if (
				attempt < OGP_MAX_ATTEMPTS &&
				(timedOut || TRANSIENT_HTTP_STATUSES.has(status))
			) {
				await setTimeout(OGP_RETRY_DELAY_MS);
				continue;
			}

			const reason = status
				? `HTTP ${status}`
				: timedOut
					? "timeout"
					: getSafeFailureReason(cause);
			console.warn(`[OGP] ${fallbackSiteName || "invalid host"}: ${reason}`);
			break;
		}
	}

	return {
		title: "",
		description: "",
		image: "",
		site_name: fallbackSiteName,
		favicon: "",
	};
}
