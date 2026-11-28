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

const YOUTUBE_ALLOW_POLICY =
	"accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
const SPOTIFY_ALLOW_POLICY =
	"autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
const SOUNDCLOUD_ALLOW_POLICY = "autoplay";
const HATENA_FIXED_STYLE =
	"width: 100%; max-width: 500px; height: 190px; border: 0;";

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

function isWhitespace(ch: string): boolean {
	return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function isAttrNameChar(ch: string): boolean {
	return /[a-zA-Z0-9_:-]/.test(ch);
}

/**
 * HTMLコメントと属性値の引用符を考慮して最初の有効な <iframe> 開始タグの属性を抽出する。
 */
function extractIframeAttributes(
	rawHtml: string,
): Record<string, string> | null {
	const len = rawHtml.length;
	let i = 0;

	while (i < len) {
		if (rawHtml.startsWith("<!--", i)) {
			const endComment = rawHtml.indexOf("-->", i + 4);
			if (endComment === -1) return null;
			i = endComment + 3;
			continue;
		}

		if (rawHtml[i] === "<") {
			const next = rawHtml.slice(i + 1, i + 7).toLowerCase();
			const afterTag = rawHtml[i + 7];
			if (
				next === "iframe" &&
				(afterTag === undefined ||
					isWhitespace(afterTag) ||
					afterTag === "/" ||
					afterTag === ">")
			) {
				i += 7;
				const attrs: Record<string, string> = {};

				while (i < len) {
					while (i < len && isWhitespace(rawHtml[i])) i += 1;
					if (i >= len) return null;
					if (rawHtml[i] === ">") return attrs;
					if (rawHtml[i] === "/") {
						if (rawHtml[i + 1] === ">") return attrs;
						i += 1;
						continue;
					}

					const nameStart = i;
					while (i < len && isAttrNameChar(rawHtml[i])) i += 1;
					if (i === nameStart) {
						i += 1;
						continue;
					}
					const name = rawHtml.slice(nameStart, i).toLowerCase();

					while (i < len && isWhitespace(rawHtml[i])) i += 1;
					let value = "";
					if (rawHtml[i] === "=") {
						i += 1;
						while (i < len && isWhitespace(rawHtml[i])) i += 1;
						const quote = rawHtml[i];
						if (quote === '"' || quote === "'") {
							i += 1;
							const valStart = i;
							while (i < len && rawHtml[i] !== quote) i += 1;
							value = rawHtml.slice(valStart, i);
							if (i < len) i += 1;
						} else {
							const valStart = i;
							while (
								i < len &&
								!isWhitespace(rawHtml[i]) &&
								rawHtml[i] !== ">"
							) {
								i += 1;
							}
							value = rawHtml.slice(valStart, i);
						}
					}

					if (!(name in attrs)) {
						attrs[name] = value;
					}
				}
				return null;
			}
		}

		i += 1;
	}

	return null;
}

function sanitizeDimension(value?: string): string | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	return /^\d+(?:%|px)?$/.test(trimmed) ? trimmed : undefined;
}

function parsePositiveInteger(value?: string): number | undefined {
	if (!value) return undefined;
	const trimmed = value.trim();
	if (!/^[1-9]\d*$/.test(trimmed)) return undefined;
	const parsed = Number.parseInt(trimmed, 10);
	return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export interface SanitizeOembedOptions {
	fillContainer?: boolean;
	preserveAspectRatio?: boolean;
	allow?: string;
	fixedStyle?: string;
	fallbackTitle?: string;
}

export function sanitizeOembedHtml(
	rawHtml: string,
	allowedHosts: readonly string[],
	options: SanitizeOembedOptions = {},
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

	let width: string | undefined;
	let height: string | undefined;
	let style: string | undefined = options.fixedStyle;

	if (options.preserveAspectRatio) {
		const rawW = parsePositiveInteger(attrs.width) ?? 16;
		const rawH = parsePositiveInteger(attrs.height) ?? 9;
		width = "100%";
		style = `width: 100%; height: auto; aspect-ratio: ${rawW} / ${rawH}; border: 0;`;
	} else if (options.fillContainer) {
		width = "100%";
		height = "100%";
	} else {
		width = sanitizeDimension(attrs.width);
		height = sanitizeDimension(attrs.height);
	}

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
	if (style) parts.push(`style="${escapeHtmlAttribute(style)}"`);
	if (options.allow) parts.push(`allow="${escapeHtmlAttribute(options.allow)}"`);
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
					allow: YOUTUBE_ALLOW_POLICY,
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
					allow: YOUTUBE_ALLOW_POLICY,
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
					allow: SPOTIFY_ALLOW_POLICY,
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
					allow: SOUNDCLOUD_ALLOW_POLICY,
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
					fixedStyle: HATENA_FIXED_STYLE,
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
			return processReddit(ctx);
		case "speaker-deck":
			return processOembed(
				ctx,
				"https://speakerdeck.com/oembed.json",
				"speaker-deck-embed",
				{
					preserveAspectRatio: true,
					allowedIframeHosts: ["speakerdeck.com"],
				},
			);
		case "other":
			return processOgpCard(ctx, "other");
		case "skip":
			return null;
	}
}

interface OembedOptions extends SanitizeOembedOptions {
	format?: string;
	allowedIframeHosts: readonly string[];
}

async function processOembed(
	ctx: EmbedContext,
	endpoint: string,
	wrapperClass: string,
	{ format, allowedIframeHosts, ...sanitizeOptions }: OembedOptions,
): Promise<EmbedResult | null> {
	const formatQuery = format ? `format=${format}&` : "";
	const rawHtml = await (ctx.fetchOembedHtml ?? fetchOembedHtml)(
		`${endpoint}?${formatQuery}url=${encodeURIComponent(ctx.url)}`,
	);
	if (!rawHtml) return null;

	const sanitizedHtml = sanitizeOembedHtml(rawHtml, allowedIframeHosts, {
		...sanitizeOptions,
		fallbackTitle: ctx.linkTitle,
	});
	if (!sanitizedHtml) return null;

	return embedResult(sanitizedHtml, wrapperClass);
}

const REDDIT_IFRAME_HOSTS = [
	"embed.reddit.com",
	"www.redditmedia.com",
	"www.reddit.com",
] as const;

async function processReddit(ctx: EmbedContext): Promise<EmbedResult | null> {
	const rawHtml = await (ctx.fetchOembedHtml ?? fetchOembedHtml)(
		`https://www.reddit.com/oembed?url=${encodeURIComponent(ctx.url)}`,
	);
	if (!rawHtml) return null;

	const sanitizedIframe = sanitizeOembedHtml(rawHtml, REDDIT_IFRAME_HOSTS, {
		fallbackTitle: ctx.linkTitle,
	});
	if (sanitizedIframe) {
		return embedResult(sanitizedIframe, "reddit-embed");
	}

	if (/<blockquote\b/i.test(rawHtml)) {
		const html = Templates.generateRedditEmbedHtml(ctx.url, ctx.linkTitle);
		if (html) return embedResult(html, "reddit-embed");
	}

	return null;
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
