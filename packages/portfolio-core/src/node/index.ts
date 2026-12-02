import { setTimeout as delay } from "node:timers/promises";
import type { Root } from "mdast";
import ogs from "open-graph-scraper";
import { errors, getGlobalDispatcher, interceptors } from "undici";
import type { Plugin } from "unified";
import { extractHostname } from "../markdown/embed-links/templates.js";
import {
	createUnifiedEmbedLinks,
	type OgpData,
	type SatteriEmbedLinksOptions,
} from "../markdown/index.js";

const OGP_REQUEST_TIMEOUT_SECONDS = 5;
const OGP_RETRY_DELAY_MS = 1_000;
const OGP_MAX_ATTEMPTS = 2;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const OEMBED_REQUEST_TIMEOUT_MS = 5000;

const dispatcher = getGlobalDispatcher().compose(interceptors.responseError());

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

export async function fetchOembedHtml(url: string): Promise<string | null> {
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
			fetch(url, { signal: controller.signal }),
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

export async function fetchOGP(url: string): Promise<OgpData> {
	const fallbackSiteName = extractHostname(url);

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
 * Provides Node-side oEmbed and OGP defaults (requires optional `open-graph-scraper` / `undici` peers)
 * so `@suzuuuuu09/portfolio-core/markdown` stays network- and Node-free.
 */
export function createNodeUnifiedEmbedLinks(
	options: SatteriEmbedLinksOptions = {},
): Plugin<[], Root> {
	return createUnifiedEmbedLinks({
		...options,
		fetchOembedHtml: options.fetchOembedHtml ?? fetchOembedHtml,
		fetchOGP: options.fetchOGP ?? fetchOGP,
	});
}
