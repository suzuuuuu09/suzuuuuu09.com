import * as Detect from "./detect";
import { fetchOGP } from "./ogs";
import * as Templates from "./templates";
import type {
	EmbedContext,
	EmbedResult,
	OgpCache,
	OgpData,
	ServiceType,
} from "./types";

const EMBED_REQUEST_TIMEOUT_MS = 5000;

function escapeHtmlAttribute(value: string): string {
	return value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

function decodeBasicHtmlEntities(value: string): string {
	return value
		.replaceAll("&quot;", '"')
		.replaceAll("&#39;", "'")
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&amp;", "&");
}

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

function extractIframeAttributes(
	rawHtml: string,
): Record<string, string> | null {
	const iframeMatch = rawHtml.match(/<iframe\b([^>]*)>/i);
	if (!iframeMatch) return null;

	const attrs: Record<string, string> = {};
	const attrRegex =
		/([a-zA-Z0-9_-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
	const attrSource = iframeMatch[1];
	let match: RegExpExecArray | null;
	while ((match = attrRegex.exec(attrSource)) !== null) {
		const name = match[1].toLowerCase();
		const value = match[2] ?? match[3] ?? match[4] ?? "";
		attrs[name] = value;
	}

	return attrs;
}

function sanitizeDimension(value?: string): string | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	return /^\d+(?:%|px)?$/.test(trimmed) ? trimmed : undefined;
}

export function sanitizeOembedHtml(
	rawHtml: string,
	allowedHosts: readonly string[],
	options: { fillContainer?: boolean; fallbackTitle?: string } = {},
): string | null {
	const attrs = extractIframeAttributes(rawHtml);
	if (!attrs?.src) return null;

	let parsedUrl: URL;
	try {
		parsedUrl = new URL(decodeBasicHtmlEntities(attrs.src).trim());
	} catch {
		return null;
	}

	if (
		parsedUrl.protocol !== "https:" ||
		!isAllowedIframeHost(parsedUrl.hostname, allowedHosts)
	) {
		return null;
	}

	const width = options.fillContainer
		? "100%"
		: sanitizeDimension(attrs.width);
	const height = options.fillContainer
		? "100%"
		: sanitizeDimension(attrs.height);
	const title =
		decodeBasicHtmlEntities(attrs.title ?? "").trim() ||
		options.fallbackTitle ||
		"Embedded content";

	const parts = [
		`src="${escapeHtmlAttribute(parsedUrl.href)}"`,
		`title="${escapeHtmlAttribute(title)}"`,
	];
	if (width) parts.push(`width="${width}"`);
	if (height) parts.push(`height="${height}"`);
	parts.push(
		'frameborder="0"',
		'loading="lazy"',
		'referrerpolicy="strict-origin-when-cross-origin"',
		"allowfullscreen",
	);

	return `<iframe ${parts.join(" ")}></iframe>`;
}

export async function fetchOembedHtml(url: string): Promise<string | null> {
	const controller = new AbortController();
	let timeout: ReturnType<typeof setTimeout> | undefined;
	const timeoutPromise = new Promise<null>((resolve) => {
		timeout = setTimeout(() => {
			controller.abort();
			resolve(null);
		}, EMBED_REQUEST_TIMEOUT_MS);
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

// キャッシュ付きOGP取得ヘルパー
async function fetchOgpWithCache(
	url: string,
	cache: OgpCache,
	fetcher: (url: string) => Promise<OgpData>,
): Promise<OgpData> {
	const cached = cache.get(url);
	if (cached) return cached;

	const ogpData = await fetcher(url);
	cache.set(url, ogpData);
	return ogpData;
}

function embedResult(html: string, wrapperClass?: string): EmbedResult {
	return { html, wrapperClass };
}

export async function processLink(
	ctx: EmbedContext,
	urlType: ServiceType,
): Promise<EmbedResult | null> {
	switch (urlType) {
		case "youtube":
			return processOembed(
				ctx,
				"https://www.youtube.com/oembed",
				"youtube-embed",
				{
					format: "json",
					fillContainer: true,
					allowedIframeHosts: [
						"www.youtube.com",
						"youtube.com",
						"www.youtube-nocookie.com",
					],
				},
			);
		case "youtube-shorts":
			return processOembed(
				ctx,
				"https://www.youtube.com/oembed",
				"youtube-shorts-embed",
				{
					format: "json",
					fillContainer: true,
					allowedIframeHosts: [
						"www.youtube.com",
						"youtube.com",
						"www.youtube-nocookie.com",
					],
				},
			);
		case "twitter":
			return processTwitter(ctx);
		case "spotify":
			return processOembed(
				ctx,
				"https://open.spotify.com/oembed",
				"spotify-embed",
				{
					allowedIframeHosts: ["open.spotify.com"],
				},
			);
		case "soundcloud":
			return processOembed(
				ctx,
				"https://soundcloud.com/oembed",
				"soundcloud-embed",
				{
					format: "json",
					allowedIframeHosts: ["w.soundcloud.com"],
				},
			);
		case "google-slides":
			return processGoogleSlides(ctx);
		case "github-gist":
			return processGithubGist(ctx);
		case "codepen":
			return processCodepen(ctx);
		case "hatena-blog":
			return processOembed(
				ctx,
				"https://hatena.blog/oembed",
				"hatena-blog-embed",
				{
					format: "json",
					allowedIframeHosts: [
						"hatenablog-parts.com",
						"hatenablog.com",
						"*.hatenablog.com",
						"*.hatenablog.jp",
						"*.hatenadiary.com",
						"*.hatenadiary.jp",
					],
				},
			);
		case "note":
			return processNote(ctx);
		case "reddit":
			return processOembed(
				ctx,
				"https://www.reddit.com/oembed",
				"reddit-embed",
				{
					allowedIframeHosts: [
						"embed.reddit.com",
						"www.redditmedia.com",
						"www.reddit.com",
					],
				},
			);
		case "speaker-deck":
			return processOembed(
				ctx,
				"https://speakerdeck.com/oembed.json",
				"speaker-deck-embed",
				{
					fillContainer: true,
					allowedIframeHosts: ["speakerdeck.com"],
				},
			);
		case "other":
			return processOgpCard(ctx, "other");
		case "skip":
			return null;
	}
}

interface OembedOptions {
	format?: string;
	fillContainer?: boolean;
	allowedIframeHosts: readonly string[];
}

async function processOembed(
	ctx: EmbedContext,
	endpoint: string,
	wrapperClass: string,
	{ format, fillContainer = false, allowedIframeHosts }: OembedOptions,
): Promise<EmbedResult | null> {
	const formatQuery = format ? `format=${format}&` : "";
	const rawHtml = await (ctx.fetchOembedHtml ?? fetchOembedHtml)(
		`${endpoint}?${formatQuery}url=${encodeURIComponent(ctx.url)}`,
	);
	if (!rawHtml) return null;

	const sanitizedHtml = sanitizeOembedHtml(rawHtml, allowedIframeHosts, {
		fillContainer,
		fallbackTitle: ctx.linkTitle,
	});
	if (!sanitizedHtml) return null;

	return embedResult(sanitizedHtml, wrapperClass);
}

// --- 各サービス用プロセッサ ---

export async function processTwitter(
	ctx: EmbedContext,
): Promise<EmbedResult | null> {
	const tweetId = Detect.extractTwitterId(ctx.url);

	if (tweetId) {
		const html = Templates.generateTwitterEmbedHtml(ctx.url, tweetId);
		return embedResult(html, "twitter-embed");
	}

	// ユーザーページ等はOGPカード
	return processOgpCard(ctx, "twitter");
}

export async function processGoogleSlides(
	ctx: EmbedContext,
): Promise<EmbedResult | null> {
	const embedUrl = Detect.convertToGoogleSlidesEmbedUrl(ctx.url);
	if (!embedUrl) return null;

	const html = Templates.generateGoogleSlidesEmbedHtml(embedUrl, ctx.linkTitle);
	return embedResult(html);
}

export async function processGithubGist(
	ctx: EmbedContext,
): Promise<EmbedResult> {
	const html = Templates.generateGithubGistEmbedHtml(ctx.url);
	return embedResult(html);
}

export async function processCodepen(
	ctx: EmbedContext,
): Promise<EmbedResult | null> {
	// NOTE: CodePenでoEmbedが使えないので、slug/hashを抽出して手動で埋め込みコードを生成
	const slugHash = Detect.extractCodepenSlugHash(ctx.url);
	if (!slugHash) return null;

	const html = Templates.generateCodepenEmbedHtml(slugHash);
	return embedResult(html);
}

export async function processNote(
	ctx: EmbedContext,
): Promise<EmbedResult | null> {
	const articleId = Detect.extractNoteArticleId(ctx.url);

	if (!articleId) return null;

	const embedUrl = `https://note.com/embed/notes/${articleId}`;
	const html = Templates.generateNoteEmbedHtml(embedUrl);

	// Noteは特殊なiframe構造を持っていたため、wrapperClassを指定して再現
	return embedResult(html, "note-embed");
}

export async function processOgpCard(
	ctx: EmbedContext,
	typeOverride?: string,
): Promise<EmbedResult> {
	const ogpData = await fetchOgpWithCache(
		ctx.url,
		ctx.cache,
		ctx.fetchOGP ?? fetchOGP,
	);
	const typeClass = typeOverride || "external";
	const html = Templates.generateCardHtml(
		ctx.url,
		ogpData,
		ctx.linkTitle,
		typeClass,
	);

	return embedResult(html);
}
