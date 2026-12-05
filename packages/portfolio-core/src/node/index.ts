import {
	lookup as dnsLookup,
	type LookupAddress,
	type LookupOptions,
} from "node:dns";
import { createRequire } from "node:module";
import { isIP, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import type { TLSSocket } from "node:tls";
import type { Root } from "mdast";
import type { Dispatcher as UndiciDispatcher } from "undici";
import type { Plugin } from "unified";
import {
	escapeHtml,
	extractHostname,
} from "../markdown/embed-links/templates.js";
import {
	createUnifiedEmbedLinks,
	type EmbedLinksOptions,
	type OgpData,
	type SanitizeOembedOptions,
} from "../markdown/index.js";

export type { SanitizeOembedOptions };

const require = createRequire(import.meta.url);

type DominoModule = {
	createDocument(html?: string, force?: boolean): Document;
};
type UndiciModule = typeof import("undici");
type OgsFunction = typeof import("open-graph-scraper");

let cachedDomino: DominoModule | undefined;
let cachedUndici: UndiciModule | undefined;
let cachedOgs: OgsFunction | undefined;
let cachedDefaultDispatcher: SafeDispatcher | undefined;

function loadDomino(): DominoModule {
	if (!cachedDomino) {
		cachedDomino = require("@mixmark-io/domino") as DominoModule;
	}
	return cachedDomino;
}

function loadUndici(): UndiciModule {
	if (!cachedUndici) {
		cachedUndici = require("undici") as UndiciModule;
	}
	return cachedUndici;
}

async function loadOgs(): Promise<OgsFunction> {
	if (!cachedOgs) {
		const mod = await import("open-graph-scraper");
		cachedOgs =
			(mod as unknown as { default?: OgsFunction }).default ??
			(mod as unknown as OgsFunction);
	}
	return cachedOgs;
}

function getDefaultDispatcher(): SafeDispatcher {
	if (!cachedDefaultDispatcher) {
		cachedDefaultDispatcher = createSafeDispatcher();
	}
	return cachedDefaultDispatcher;
}

const OGP_REQUEST_TIMEOUT_SECONDS = 5;
const OGP_RETRY_DELAY_MS = 1_000;
const OGP_MAX_ATTEMPTS = 2;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const OEMBED_REQUEST_TIMEOUT_MS = 5000;

function isAllowedIframeHost(
	hostname: string,
	allowedHosts: readonly string[],
): boolean {
	const normalized = hostname.toLowerCase();
	return allowedHosts.some((rule) => {
		const target = rule.toLowerCase();
		if (target.startsWith("*.")) {
			const suffix = target.slice(1);
			return normalized.endsWith(suffix) && normalized.length > suffix.length;
		}
		return normalized === target;
	});
}

function sanitizeDimension(value?: string | null): string | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	return /^\d+(?:%|px)?$/.test(trimmed) ? trimmed : undefined;
}

function parsePositiveInteger(value?: string | null): number | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
	const parsed = Number.parseInt(trimmed, 10);
	return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Reconstructs untrusted oEmbed HTML fragments into an allowlisted HTTPS `<iframe>`.
 * Lazily loads optional peer `@mixmark-io/domino` when called and stays confined to `/node`.
 */
export function sanitizeOembedHtml(
	rawHtml: string,
	allowedHosts: readonly string[],
	options: SanitizeOembedOptions = {},
): string | null {
	const { createDocument } = loadDomino();
	const doc = createDocument(rawHtml);
	const iframe = doc.querySelector("iframe");
	const rawSrc = iframe?.getAttribute("src")?.trim();
	if (!iframe || !rawSrc) return null;

	let parsedUrl: URL;
	try {
		parsedUrl = new URL(rawSrc);
	} catch {
		return null;
	}

	if (
		parsedUrl.protocol !== "https:" ||
		!isAllowedIframeHost(parsedUrl.hostname, allowedHosts)
	) {
		return null;
	}

	let width: string | undefined;
	let height: string | undefined;
	let style: string | undefined = options.fixedStyle;

	if (options.preserveAspectRatio) {
		const rawW = parsePositiveInteger(iframe.getAttribute("width")) ?? 16;
		const rawH = parsePositiveInteger(iframe.getAttribute("height")) ?? 9;
		width = "100%";
		style = `width: 100%; height: auto; aspect-ratio: ${rawW} / ${rawH}; border: 0;`;
	} else if (options.fillContainer) {
		width = "100%";
		height = "100%";
	} else {
		width = sanitizeDimension(iframe.getAttribute("width"));
		height = sanitizeDimension(iframe.getAttribute("height"));
	}

	const title =
		iframe.getAttribute("title")?.trim() ||
		options.fallbackTitle ||
		"Embedded content";

	const parts = [
		`src="${escapeHtml(parsedUrl.href)}"`,
		`title="${escapeHtml(title)}"`,
	];
	if (width) parts.push(`width="${width}"`);
	if (height) parts.push(`height="${height}"`);
	if (style) parts.push(`style="${escapeHtml(style)}"`);
	if (options.allow) parts.push(`allow="${escapeHtml(options.allow)}"`);
	parts.push(
		'frameborder="0"',
		'loading="lazy"',
		'referrerpolicy="strict-origin-when-cross-origin"',
		"allowfullscreen",
	);

	return `<iframe ${parts.join(" ")}></iframe>`;
}

export function hasOembedBlockquote(rawHtml: string): boolean {
	return Boolean(
		loadDomino().createDocument(rawHtml).querySelector("blockquote"),
	);
}

function isPrivateIpv4(ip: string): boolean {
	const parts = ip.split(".").map(Number);
	if (
		parts.length !== 4 ||
		parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
	) {
		return true;
	}
	const [a = 0, b = 0, c = 0] = parts;
	return (
		a === 0 ||
		a === 10 ||
		(a === 100 && b >= 64 && b <= 127) ||
		a === 127 ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 0 && (c === 0 || c === 2)) ||
		(a === 192 && b === 88 && c === 99) ||
		(a === 192 && b === 168) ||
		(a === 198 && (b === 18 || b === 19)) ||
		(a === 198 && b === 51 && c === 100) ||
		(a === 203 && b === 0 && c === 113) ||
		a >= 224
	);
}

function parseIpv6ToBigInt(rawIp: string): bigint | null {
	let ip = rawIp
		.trim()
		.replace(/^\[|\]$/g, "")
		.split("%")[0]!
		.toLowerCase();
	if (isIP(ip) !== 6) return null;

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
		const high = ((parts[0]! << 8) | parts[1]!).toString(16);
		const low = ((parts[2]! << 8) | parts[3]!).toString(16);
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

	if (inIpv6Cidr(value, "::ffff:0:0", 96)) {
		const v4 = Number(value & 0xffffffffn);
		const ipv4 = `${(v4 >>> 24) & 0xff}.${(v4 >>> 16) & 0xff}.${(v4 >>> 8) & 0xff}.${v4 & 0xff}`;
		return isPrivateIpv4(ipv4);
	}

	if (!inIpv6Cidr(value, "2000::", 3)) {
		return true;
	}

	return (
		inIpv6Cidr(value, "2001::", 23) ||
		inIpv6Cidr(value, "2001:db8::", 32) ||
		inIpv6Cidr(value, "2002::", 16) ||
		inIpv6Cidr(value, "3fff::", 20)
	);
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
	const ip = rawIp
		.trim()
		.replace(/^\[|\]$/g, "")
		.split("%")[0]!
		.toLowerCase();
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

export interface SafeConnectOptions {
	hostname: string;
	host?: string;
	protocol: string;
	port: string;
	servername?: string;
	localAddress?: string | null;
	httpSocket?: Socket;
	resolvedIp: string;
}

export type SafeConnectCallback = (
	err: Error | null,
	socket: Socket | TLSSocket | null,
) => void;

export interface SafeDispatchOptions {
	origin?: string | URL;
	path: string;
	method: string;
}

export interface SafeDispatchHandler {
	onConnect?(abort: (err?: Error) => void): void;
	onError?(err: Error): void;
	onResponseStarted?(): void;
	onHeaders?(
		statusCode: number,
		headers: Buffer[],
		resume: () => void,
		statusText: string,
	): boolean;
	onData?(chunk: Buffer): boolean;
	onComplete?(trailers: string[] | null): void;
	onRequestStart?(controller: unknown, context: unknown): void;
	onResponseStart?(
		controller: unknown,
		statusCode: number,
		headers: unknown,
		statusMessage?: string,
	): void;
	onResponseData?(controller: unknown, chunk: Buffer): void;
	onResponseEnd?(controller: unknown, trailers: unknown): void;
	onResponseError?(controller: unknown, error: Error): void;
}

export interface SafeDispatcher {
	dispatch(options: SafeDispatchOptions, handler: SafeDispatchHandler): boolean;
	close(): Promise<void>;
	destroy(): Promise<void>;
	destroy(err: Error | null): Promise<void>;
	readonly closed?: boolean;
	readonly destroyed?: boolean;
}

export interface SafeDispatcherOptions {
	lookup?: typeof dnsLookup;
	/**
	 * Optional socket dialer invoked ONLY after hostname, IP-literal, and DNS
	 * validation have all succeeded (primarily for isolated local tests).
	 */
	dialValidated?: (
		options: SafeConnectOptions,
		callback: SafeConnectCallback,
	) => void;
}

type LookupCallback = (
	err: NodeJS.ErrnoException | null,
	address: string | LookupAddress[],
	family?: number,
) => void;

export function createSafeDispatcher(
	options: SafeDispatcherOptions = {},
): SafeDispatcher {
	const { Agent, buildConnector, interceptors } = loadUndici();
	const lookupImpl = options.lookup ?? dnsLookup;
	const safeLookup: typeof dnsLookup = ((
		hostname: string,
		lookupOptions: LookupOptions | number | undefined | LookupCallback,
		callback?: LookupCallback,
	) => {
		const opts =
			typeof lookupOptions === "function" ? undefined : lookupOptions;
		const cb = typeof lookupOptions === "function" ? lookupOptions : callback;
		if (!cb) return;

		(
			lookupImpl as (
				hostname: string,
				options: LookupOptions | number | undefined,
				callback: LookupCallback,
			) => void
		)(hostname, opts, (err, address, family) => {
			if (err) {
				cb(err, address, family);
				return;
			}
			const resolved = Array.isArray(address)
				? address.map((entry) => entry.address)
				: [address];
			if (
				resolved.length === 0 ||
				resolved.some((ip) => isPrivateOrReservedIp(ip))
			) {
				cb(
					new Error("Blocked private or reserved IP address"),
					address,
					family,
				);
				return;
			}
			cb(null, address, family);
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
					dialValidated(
						{
							...connectOptions,
							resolvedIp: host,
						} as SafeConnectOptions,
						callback as SafeConnectCallback,
					);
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
					dialValidated(
						{
							...connectOptions,
							resolvedIp: address,
						} as SafeConnectOptions,
						callback as SafeConnectCallback,
					);
				});
				return;
			}

			defaultConnect(connectOptions, callback);
		},
	});

	return safeAgent.compose(interceptors.responseError());
}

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

export function normalizeFaviconUrl(url: string, favicon: string): string {
	if (!favicon || favicon === "") return "";

	try {
		if (/^https?:\/\//.test(favicon)) {
			return favicon;
		}

		const baseUrl = new URL(url);
		if (favicon.startsWith("//")) {
			return `${baseUrl.protocol}${favicon}`;
		}
		if (favicon.startsWith("/")) {
			return `${baseUrl.origin}${favicon}`;
		}
		return `${baseUrl.origin}/${favicon}`;
	} catch {
		return "";
	}
}

export async function fetchOembedHtml(
	url: string,
	{ dispatcher }: { dispatcher?: SafeDispatcher } = {},
): Promise<string | null> {
	try {
		assertSafePublicUrl(url);
	} catch (error) {
		const reason = getSafeFailureReason(
			error instanceof Error ? error : undefined,
		);
		console.warn(`[oEmbed] blocked request: ${reason}`);
		return null;
	}

	const { fetch: undiciFetch } = loadUndici();
	const controller = new AbortController();
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const timeoutPromise = new Promise<null>((resolve) => {
		timeout = globalThis.setTimeout(() => {
			controller.abort();
			resolve(null);
		}, OEMBED_REQUEST_TIMEOUT_MS);
	});

	try {
		const response = await Promise.race([
			undiciFetch(url, {
				signal: controller.signal,
				// SafeDispatcher enforces the dispatch(options, handler) contract Undici invokes
				// while keeping optional peer "undici" out of emitted .d.ts declarations.
				dispatcher: (dispatcher ??
					getDefaultDispatcher()) as unknown as UndiciDispatcher,
			}),
			timeoutPromise,
		]);
		if (!response?.ok) return null;

		const data = await Promise.race([response.json(), timeoutPromise]);
		if (
			typeof data === "object" &&
			data !== null &&
			"html" in data &&
			typeof data.html === "string"
		) {
			return data.html;
		}
	} catch {
		return null;
	} finally {
		if (timeout) clearTimeout(timeout);
	}

	return null;
}

export async function fetchOGP(
	url: string,
	{ dispatcher }: { dispatcher?: SafeDispatcher } = {},
): Promise<OgpData> {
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

	const { errors } = loadUndici();
	const ogs = await loadOgs();
	const options = {
		url,
		timeout: OGP_REQUEST_TIMEOUT_SECONDS,
		fetchOptions: {
			// SafeDispatcher enforces the dispatch(options, handler) contract Undici invokes
			// while keeping optional peer "undici" out of emitted .d.ts declarations.
			dispatcher: (dispatcher ??
				getDefaultDispatcher()) as unknown as UndiciDispatcher,
		},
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
				await delay(OGP_RETRY_DELAY_MS);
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

/**
 * Provides Node-side oEmbed sanitization, SSRF-safe OGP, and network fetch defaults
 * so `@suzuuuuu09/portfolio-core/markdown` stays network-, domino-, and Node-free.
 */
export function createNodeUnifiedEmbedLinks(
	options: EmbedLinksOptions = {},
): Plugin<[], Root> {
	return createUnifiedEmbedLinks({
		...options,
		fetchOembedHtml: options.fetchOembedHtml ?? fetchOembedHtml,
		fetchOGP: options.fetchOGP ?? fetchOGP,
		sanitizeOembedHtml: options.sanitizeOembedHtml ?? sanitizeOembedHtml,
		hasOembedBlockquote: options.hasOembedBlockquote ?? hasOembedBlockquote,
	});
}
