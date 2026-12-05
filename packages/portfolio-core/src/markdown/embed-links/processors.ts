import * as Detect from "./detect.js";
import * as Templates from "./templates.js";
import type {
	EmbedContext,
	EmbedResult,
	OgpCache,
	OgpData,
	SanitizeOembedOptions,
	ServiceType,
} from "./types.js";

const YOUTUBE_ALLOW_POLICY =
	"accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share";
const SPOTIFY_ALLOW_POLICY =
	"autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture";
const SOUNDCLOUD_ALLOW_POLICY = "autoplay";
const HATENA_FIXED_STYLE =
	"width: 100%; max-width: 500px; height: 190px; border: 0;";
const REDDIT_IFRAME_HOSTS = [
	"embed.reddit.com",
	"www.redditmedia.com",
	"www.reddit.com",
] as const;

async function fallbackFetchOgp(url: string): Promise<OgpData> {
	return {
		title: "",
		description: "",
		image: "",
		site_name: Templates.extractHostname(url),
		favicon: "",
	};
}

async function fetchOgpWithCache(
	url: string,
	cache: OgpCache,
	fetcher: (url: string) => Promise<OgpData>,
	inFlightOgp?: Map<string, Promise<OgpData>>,
): Promise<OgpData> {
	const cached = cache.get(url);
	if (cached) return cached;

	const pending = inFlightOgp?.get(url);
	if (pending) return pending;

	const request = (async () => {
		try {
			const ogpData = await fetcher(url);
			cache.set(url, ogpData);
			return ogpData;
		} finally {
			inFlightOgp?.delete(url);
		}
	})();

	inFlightOgp?.set(url, request);
	return request;
}

function embedResult(html: string, wrapperClass?: string): EmbedResult {
	return { html, wrapperClass };
}

export async function processLink(
	ctx: EmbedContext,
	urlType: ServiceType,
): Promise<EmbedResult | null> {
	if (urlType === "skip") return null;

	if (ctx.safePreview) {
		return embedResult(
			Templates.generateSafePreviewCardHtml(ctx.url, ctx.linkTitle, urlType),
		);
	}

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
	// Fail closed unless the host injects both an oEmbed fetcher and an HTML sanitizer.
	if (!ctx.fetchOembedHtml || !ctx.sanitizeOembedHtml) return null;

	const formatQuery = format ? `format=${format}&` : "";
	const rawHtml = await ctx.fetchOembedHtml(
		`${endpoint}?${formatQuery}url=${encodeURIComponent(ctx.url)}`,
	);
	if (!rawHtml) return null;

	const sanitizedHtml = ctx.sanitizeOembedHtml(rawHtml, allowedIframeHosts, {
		...sanitizeOptions,
		fallbackTitle: ctx.linkTitle,
	});
	if (!sanitizedHtml) return null;

	return embedResult(sanitizedHtml, wrapperClass);
}

async function processReddit(ctx: EmbedContext): Promise<EmbedResult | null> {
	if (!ctx.fetchOembedHtml || !ctx.sanitizeOembedHtml) return null;

	const rawHtml = await ctx.fetchOembedHtml(
		`https://www.reddit.com/oembed?url=${encodeURIComponent(ctx.url)}`,
	);
	if (!rawHtml) return null;

	const sanitizedIframe = ctx.sanitizeOembedHtml(rawHtml, REDDIT_IFRAME_HOSTS, {
		fallbackTitle: ctx.linkTitle,
	});
	if (sanitizedIframe) {
		return embedResult(sanitizedIframe, "reddit-embed");
	}

	if (ctx.hasOembedBlockquote?.(rawHtml)) {
		const html = Templates.generateRedditEmbedHtml(ctx.url, ctx.linkTitle);
		if (html) return embedResult(html, "reddit-embed");
	}

	return null;
}

export async function processTwitter(
	ctx: EmbedContext,
): Promise<EmbedResult | null> {
	const tweetId = Detect.extractTwitterId(ctx.url);

	if (tweetId) {
		const html = Templates.generateTwitterEmbedHtml(ctx.url, tweetId);
		return embedResult(html, "twitter-embed");
	}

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
	return embedResult(html, "note-embed");
}

export async function processOgpCard(
	ctx: EmbedContext,
	typeOverride?: string,
): Promise<EmbedResult> {
	const ogpData = await fetchOgpWithCache(
		ctx.url,
		ctx.cache,
		ctx.fetchOGP ?? fallbackFetchOgp,
		ctx.inFlightOgp,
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
