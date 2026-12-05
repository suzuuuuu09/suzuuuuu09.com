export interface OgpData {
	title?: string;
	description?: string;
	site_name?: string;
	image?: string;
	favicon?: string;
	[key: string]: string | undefined;
}

export type ServiceType =
	| "youtube"
	| "youtube-shorts"
	| "twitter"
	| "spotify"
	| "soundcloud"
	| "google-slides"
	| "github-gist"
	| "codepen"
	| "hatena-blog"
	| "note"
	| "reddit"
	| "speaker-deck"
	| "other"
	| "skip";

export interface SanitizeOembedOptions {
	fillContainer?: boolean;
	preserveAspectRatio?: boolean;
	allow?: string;
	fixedStyle?: string;
	fallbackTitle?: string;
}

export type OgpCache = Map<string, OgpData>;
export type OembedFetcher = (url: string) => Promise<string | null>;
export type OgpFetcher = (url: string) => Promise<OgpData>;
export type OembedHtmlSanitizer = (
	rawHtml: string,
	allowedHosts: readonly string[],
	options?: SanitizeOembedOptions,
) => string | null;
export type OembedBlockquoteDetector = (rawHtml: string) => boolean;

export interface EmbedLinksOptions {
	fetchOembedHtml?: OembedFetcher;
	fetchOGP?: OgpFetcher;
	sanitizeOembedHtml?: OembedHtmlSanitizer;
	hasOembedBlockquote?: OembedBlockquoteDetector;
	safePreview?: boolean;
}

export interface EmbedResult {
	html: string;
	wrapperClass?: string;
}

export interface EmbedContext {
	url: string;
	linkTitle: string;
	cache: OgpCache;
	inFlightOgp?: Map<string, Promise<OgpData>>;
	fetchOembedHtml?: OembedFetcher;
	fetchOGP?: OgpFetcher;
	sanitizeOembedHtml?: OembedHtmlSanitizer;
	hasOembedBlockquote?: OembedBlockquoteDetector;
	safePreview?: boolean;
}
