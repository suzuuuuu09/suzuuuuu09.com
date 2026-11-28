import { lookup as dnsLookup } from "node:dns";
import { isIP } from "node:net";
import { setTimeout } from "node:timers/promises";
import ogs from "open-graph-scraper";
import { Agent, errors, interceptors } from "undici";

const OGP_REQUEST_TIMEOUT_SECONDS = 5;
const OGP_RETRY_DELAY_MS = 1_000;
const OGP_MAX_ATTEMPTS = 2;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

function isPrivateIpv4(ip: string): boolean {
	const parts = ip.split(".").map(Number);
	if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
		return true;
	}
	const [a, b, c] = parts;
	return (
		a === 0 ||
		a === 10 ||
		(a === 100 && b >= 64 && b <= 127) ||
		a === 127 ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 0 && (c === 0 || c === 2)) ||
		(a === 192 && b === 168) ||
		(a === 198 && (b === 18 || b === 19)) ||
		(a === 198 && b === 51 && c === 100) ||
		(a === 203 && b === 0 && c === 113) ||
		a >= 224
	);
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
	const ip = rawIp.trim().replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
	const family = isIP(ip);
	if (family === 4) return isPrivateIpv4(ip);
	if (family !== 6) return true;

	if (ip === "::" || ip === "::1") return true;

	const mappedV4 = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
	if (mappedV4) return isPrivateIpv4(mappedV4[1]);

	const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
	if (mappedHex) {
		const high = Number.parseInt(mappedHex[1], 16);
		const low = Number.parseInt(mappedHex[2], 16);
		return isPrivateIpv4(
			`${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`,
		);
	}

	const firstGroup = ip.split(":")[0];
	const firstWord = firstGroup ? Number.parseInt(firstGroup, 16) : 0;
	return (
		(firstWord & 0xfe00) === 0xfc00 || // fc00::/7 (ULA)
		(firstWord & 0xffc0) === 0xfe80 || // fe80::/10 (link-local)
		(firstWord & 0xff00) === 0xff00 || // ff00::/8 (multicast)
		ip.startsWith("100::") ||
		ip.startsWith("2001:db8:")
	);
}

export function assertSafePublicUrl(rawUrl: string): URL {
	const parsed = new URL(rawUrl);
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
		throw new Error("Blocked non-HTTP(S) URL");
	}

	const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
	if (
		!host ||
		host === "localhost" ||
		host.endsWith(".localhost") ||
		host.endsWith(".local") ||
		host.endsWith(".internal")
	) {
		throw new Error("Blocked private or local hostname");
	}

	if (isIP(host) !== 0 && isPrivateOrReservedIp(host)) {
		throw new Error("Blocked private or reserved IP address");
	}

	return parsed;
}

const safeAgent = new Agent({
	connect: {
		lookup(hostname, options, callback) {
			dnsLookup(hostname, options, (err, address, family) => {
				if (err) {
					callback(err, address as never, family as never);
					return;
				}
				const resolved = Array.isArray(address)
					? address.map((entry) => entry.address)
					: [address];
				if (resolved.some((ip) => isPrivateOrReservedIp(ip))) {
					callback(
						new Error("Blocked private or reserved IP address"),
						address as never,
						family as never,
					);
					return;
				}
				callback(null, address as never, family as never);
			});
		},
	},
});

// Keep HTTP status available even when the error response isn't HTML.
const dispatcher = safeAgent.compose(interceptors.responseError());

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

function getSafeFailureReason(cause: Error | undefined): string {
	switch (cause?.message) {
		case "Page must return a header content-type with text/":
			return "unsupported content type";
		case "Page not found":
			return "page unavailable or empty";
		case "Invalid URL":
		case "Must scrape an HTML page":
		case "Blocked non-HTTP(S) URL":
		case "Blocked private or local hostname":
		case "Blocked private or reserved IP address":
			return cause.message;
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
export async function fetchOGP(url: string) {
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
