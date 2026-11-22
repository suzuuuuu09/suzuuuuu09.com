import { setTimeout } from "node:timers/promises";
import ogs from "open-graph-scraper";
import { errors, getGlobalDispatcher, interceptors } from "undici";

const OGP_REQUEST_TIMEOUT_SECONDS = 5;
const OGP_RETRY_DELAY_MS = 1_000;
const OGP_MAX_ATTEMPTS = 2;
const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

// Keep HTTP status available even when the error response isn't HTML.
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
		fallbackSiteName = new URL(url).hostname;
	} catch {
		// Invalid URLs are filtered before reaching the scraper, but keep the
		// fallback path safe if this helper is called directly.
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
