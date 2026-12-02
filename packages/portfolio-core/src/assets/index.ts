export const DEFAULT_PUBLIC_ASSET_BASE_URL = "https://content.suzuuuuu09.com";

export const IMAGE_EXTENSION_REGEX = /\.(jpe?g|png|gif|webp|avif|svg)$/i;
export const VIDEO_EXTENSION_REGEX = /\.(mp4|webm|mov)$/i;
export const MEDIA_EXTENSION_REGEX =
	/\.(jpe?g|png|gif|webp|avif|svg|mp4|webm|mov)$/i;

export type AssetMediaKind = "image" | "media";
export type AssetUrlResolver = (assetKey: string) => string;

export interface AssetUrlOptions {
	baseUrl?: string;
	resolveAssetUrl?: AssetUrlResolver;
	mediaKind?: AssetMediaKind;
}

/**
 * Strips Obsidian wiki-embed delimiters (`![[...]]`) from an asset path.
 */
export const cleanAssetPath = (imagePath: string): string => {
	return imagePath.replaceAll("![[", "").replaceAll("]]", "");
};

/**
 * Normalizes a cleaned local asset reference to its R2 object key when it targets
 * `assets/...` or a bare media filename, otherwise returns null.
 */
export function resolveAssetKey(
	path: string,
	mediaKind: AssetMediaKind = "media",
): string | null {
	if (path.startsWith("assets/")) return path;

	const extensionRegex =
		mediaKind === "image" ? IMAGE_EXTENSION_REGEX : MEDIA_EXTENSION_REGEX;
	if (extensionRegex.test(path) && !path.includes("/")) {
		return `assets/${path}`;
	}

	return null;
}

/**
 * Resolves a raw asset reference (URL, `assets/...`, or Obsidian `![[file]]`) using an
 * injected resolver or base URL rather than reading global environment variables.
 */
export function resolveAssetUrl(
	pathInput: string,
	options: AssetUrlOptions = {},
): string {
	if (!pathInput) return "";

	const path = cleanAssetPath(pathInput);
	if (path.startsWith("http://") || path.startsWith("https://")) {
		return path;
	}

	const assetKey = resolveAssetKey(path, options.mediaKind ?? "media");
	if (!assetKey) return path;

	if (options.resolveAssetUrl) {
		return options.resolveAssetUrl(assetKey);
	}

	const baseUrl = (options.baseUrl ?? DEFAULT_PUBLIC_ASSET_BASE_URL).replace(
		/\/+$/,
		"",
	);
	return `${baseUrl}/${assetKey}`;
}

/**
 * Resolves thumbnail image paths using image-extension rules from `buildThumbnailUrl`.
 */
export function buildThumbnailUrl(
	pathInput: string,
	options: Omit<AssetUrlOptions, "mediaKind"> = {},
): string {
	return resolveAssetUrl(pathInput, { ...options, mediaKind: "image" });
}

/**
 * Resolves body media paths (images and videos) with injectable base URL / proxy resolver.
 */
export function resolveMediaUrl(
	pathInput: string,
	options: Omit<AssetUrlOptions, "mediaKind"> = {},
): string {
	return resolveAssetUrl(pathInput, { ...options, mediaKind: "media" });
}
