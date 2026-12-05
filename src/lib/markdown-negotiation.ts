import vary from "vary";

export const CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";
export const HOME_LINK = '</llms.txt>; rel="describedby"';

export const DEFAULT_SECURITY_HEADERS: ReadonlyArray<
	readonly [string, string]
> = [
	["Strict-Transport-Security", "max-age=31536000"],
	["X-Frame-Options", "DENY"],
	["X-Content-Type-Options", "nosniff"],
	["Permissions-Policy", "geolocation=(), microphone=(), camera=()"],
	[
		"Content-Security-Policy",
		"frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
	],
];

const SECURITY_HEADERS = DEFAULT_SECURITY_HEADERS.map(([name]) => name);

export function escapeMarkdownLinkText(value: string): string {
	return value
		.replace(/\s+/g, " ")
		.trim()
		.replace(/[\\[\]<>`]/g, "\\$&");
}

export interface AssetFetcher {
	fetch(input: string | URL | Request): Promise<Response>;
}

interface MediaRange {
	type: string;
	subtype: string;
	quality: number;
}

function parseQuality(value: string | undefined): number {
	if (value === undefined) return 1;
	const quality = Number(value);
	return Number.isFinite(quality) ? Math.min(1, Math.max(0, quality)) : 0;
}

function parseAccept(header: string | null): MediaRange[] {
	if (!header) return [];
	return header
		.split(",")
		.map((part) => {
			const [mediaType, ...parameters] = part.trim().split(";");
			const [type, subtype] = mediaType.trim().toLowerCase().split("/");
			if (!type || !subtype) return null;
			const qualityParameter = parameters.find((parameter) =>
				parameter.trim().toLowerCase().startsWith("q="),
			);
			return {
				type,
				subtype,
				quality: parseQuality(qualityParameter?.split("=")[1]?.trim()),
			};
		})
		.filter((range): range is MediaRange => range !== null);
}

function qualityFor(
	ranges: MediaRange[],
	type: string,
	subtype: string,
): { quality: number; specificity: number } | null {
	let best: { quality: number; specificity: number } | null = null;
	for (const range of ranges) {
		const matches =
			(range.type === "*" && range.subtype === "*") ||
			(range.type === type &&
				(range.subtype === "*" || range.subtype === subtype));
		if (!matches) continue;
		const specificity = range.type === "*" ? 0 : range.subtype === "*" ? 1 : 2;
		if (
			best === null ||
			specificity > best.specificity ||
			(specificity === best.specificity && range.quality > best.quality)
		) {
			best = { quality: range.quality, specificity };
		}
	}
	return best;
}

export function prefersMarkdown(header: string | null): boolean {
	const ranges = parseAccept(header);
	const markdown = qualityFor(ranges, "text", "markdown");
	if (markdown?.specificity !== 2 || markdown.quality <= 0) return false;
	const html = qualityFor(ranges, "text", "html");
	const htmlQuality = html?.quality ?? 0;
	if (markdown.quality !== htmlQuality) {
		return markdown.quality > htmlQuality;
	}
	return (html?.specificity ?? 0) < 2;
}

export function withSecurityHeaders(response: Response): Response {
	const missing = DEFAULT_SECURITY_HEADERS.filter(
		([name]) => !response.headers.has(name),
	);
	if (missing.length === 0) return response;

	const headers = new Headers(response.headers);
	for (const [name, value] of missing) {
		headers.set(name, value);
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	});
}

function pageKey(pathname: string): string {
	const path = pathname
		.replace(/\/index\.html?$/i, "/")
		.replace(/\.html?$/i, "")
		.replace(/^\/+|\/+$/g, "");
	return path || "index";
}

export function isContentPage(pathname: string): boolean {
	if (/\.md$/i.test(pathname)) return false;
	const key = pageKey(pathname);
	return (
		!key.startsWith("api/") &&
		!key.startsWith("_astro/") &&
		!key.startsWith("_markdown/") &&
		!key.startsWith("~") &&
		key !== "404"
	);
}

function isDetailKey(key: string): boolean {
	return /^(?:blog|product)\/.+$/.test(key);
}

function markdownCandidates(pathname: string): string[] {
	const key = pageKey(pathname);
	if (key === "index") return ["/_markdown/index.md"];
	if (isDetailKey(key)) return [`/${key}.md`, `/_markdown/${key}.md`];
	return [`/_markdown/${key}.md`];
}

function applyPageHeaders(
	headers: Headers,
	pathname: string,
	htmlHeaders: Headers,
): void {
	let varyHeader = headers.get("Vary") ?? "";
	const htmlVary = htmlHeaders.get("Vary");
	if (htmlVary) varyHeader = vary.append(varyHeader, htmlVary);
	headers.set("Vary", vary.append(varyHeader, "Accept"));
	headers.set("Content-Signal", CONTENT_SIGNAL);
	headers.set("Cloudflare-CDN-Cache-Control", "no-store");
	const preservedLink = htmlHeaders.get("Link");
	if (preservedLink) {
		headers.set("Link", preservedLink);
	}
	if (pageKey(pathname) === "index") {
		const link = headers.get("Link");
		if (!link) {
			headers.set("Link", HOME_LINK);
		} else if (!link.includes("</llms.txt>")) {
			headers.append("Link", HOME_LINK);
		}
	}
}

function copySecurityHeaders(target: Headers, source: Headers): void {
	for (const name of SECURITY_HEADERS) {
		const value = source.get(name);
		if (value !== null && !target.has(name)) target.set(name, value);
	}
}

const REPRESENTATION_HEADERS = [
	"If-Match",
	"If-None-Match",
	"If-Modified-Since",
	"If-Unmodified-Since",
	"Range",
	"If-Range",
];

export function staticAssetRequest(request: Request): Request {
	const headers = new Headers(request.headers);
	if (prefersMarkdown(request.headers.get("Accept"))) {
		for (const name of REPRESENTATION_HEADERS) {
			headers.delete(name);
		}
	}
	return new Request(request, { headers, redirect: "manual" });
}

async function fetchMarkdown(
	request: Request,
	assets: AssetFetcher,
	candidates: string[],
): Promise<Response | null> {
	const headers = new Headers({
		Accept: "text/markdown",
		"Accept-Encoding": "identity",
	});

	for (const candidate of candidates) {
		const assetRequest = new Request(new URL(candidate, request.url), {
			method: "GET",
			headers,
		});
		try {
			const response = await assets.fetch(assetRequest);
			if (response.status === 200) return response;
			await response.body?.cancel();
		} catch {
			continue;
		}
	}
	return null;
}

export async function negotiateMarkdown(
	request: Request,
	response: Response,
	assets: AssetFetcher,
): Promise<Response> {
	if (request.method !== "GET" && request.method !== "HEAD") return response;

	const { pathname } = new URL(request.url);
	if (!isContentPage(pathname)) return response;

	if (response.status === 304) {
		const headers = new Headers(response.headers);
		applyPageHeaders(headers, pathname, response.headers);
		return new Response(null, {
			status: response.status,
			statusText: response.statusText,
			headers,
		});
	}

	const contentType = response.headers.get("content-type") ?? "";
	if (!contentType.toLowerCase().includes("text/html")) return response;
	if (response.status === 404) {
		const headers = new Headers(response.headers);
		applyPageHeaders(headers, pathname, response.headers);

		if (!prefersMarkdown(request.headers.get("Accept"))) {
			return new Response(response.body, {
				status: response.status,
				statusText: response.statusText,
				headers,
			});
		}

		await response.body?.cancel();
		headers.set("Content-Type", "text/markdown; charset=utf-8");
		headers.set("Cache-Control", "no-store");
		headers.delete("Content-Length");
		headers.delete("Content-Encoding");
		headers.delete("ETag");
		headers.delete("Last-Modified");
		headers.delete("Content-Range");

		return new Response(
			request.method === "HEAD"
				? null
				: "# Page not found\n\nThe requested page could not be found. See the [site index](/llms.txt) for published content.\n",
			{
				status: response.status,
				statusText: response.statusText,
				headers,
			},
		);
	}

	if (response.status !== 200 && response.status !== 206) return response;

	const markdown =
		response.status === 200 && prefersMarkdown(request.headers.get("Accept"))
			? await fetchMarkdown(request, assets, markdownCandidates(pathname))
			: null;

	if (markdown === null) {
		const headers = new Headers(response.headers);
		applyPageHeaders(headers, pathname, response.headers);
		return new Response(response.body, {
			status: response.status,
			statusText: response.statusText,
			headers,
		});
	}

	await response.body?.cancel();

	const headers = new Headers(markdown.headers);
	copySecurityHeaders(headers, response.headers);
	headers.set("Content-Type", "text/markdown; charset=utf-8");
	headers.set("Cache-Control", "no-store");
	applyPageHeaders(headers, pathname, response.headers);
	headers.delete("Content-Length");
	headers.delete("Content-Encoding");

	if (request.method === "HEAD") {
		await markdown.body?.cancel();
	}

	return new Response(request.method === "HEAD" ? null : markdown.body, {
		status: 200,
		headers,
	});
}
