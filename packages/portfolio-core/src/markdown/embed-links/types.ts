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

export type OgpCache = Map<string, OgpData>;
export type OembedFetcher = (url: string) => Promise<string | null>;
export type OgpFetcher = (url: string) => Promise<OgpData>;

export interface SatteriEmbedLinksOptions {
	fetchOembedHtml?: OembedFetcher;
	fetchOGP?: OgpFetcher;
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
	fetchOembedHtml?: OembedFetcher;
	fetchOGP?: OgpFetcher;
	safePreview?: boolean;
}
