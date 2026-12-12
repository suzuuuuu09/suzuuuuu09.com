import type { Link } from "mdast";
import type { ServiceType } from "./types.js";

const SIMPLE_HOST_SERVICES: ReadonlyArray<readonly [string, ServiceType]> = [
	["x.com", "twitter"],
	["twitter.com", "twitter"],
	["open.spotify.com", "spotify"],
	["gist.github.com", "github-gist"],
	["codepen.io", "codepen"],
	["hatenablog.com", "hatena-blog"],
	["note.com", "note"],
	["soundcloud.com", "soundcloud"],
	["reddit.com", "reddit"],
	["speakerdeck.com", "speaker-deck"],
];

/**
 * Matches a hostname against an exact domain or subdomain rule.
 * - `"example.com"` matches `"example.com"` and `"sub.example.com"` (when `includeSubdomains` is true).
 * - `"*.example.com"` matches subdomains only (`"sub.example.com"`), not the apex domain.
 */
export function matchesHost(
	hostname: string,
	rule: string,
	{ includeSubdomains = true }: { includeSubdomains?: boolean } = {},
): boolean {
	const normalized = hostname.toLowerCase();
	const target = rule.toLowerCase();
	if (target.startsWith("*.")) {
		const suffix = target.slice(1);
		return normalized.endsWith(suffix) && normalized.length > suffix.length;
	}
	if (normalized === target) return true;
	return includeSubdomains && normalized.endsWith(`.${target}`);
}

export function detectUrlType(url: string): ServiceType {
	let parsedUrl: URL;
	try {
		parsedUrl = new URL(url);
	} catch {
		return "skip";
	}

	if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
		return "skip";
	}

	const hostname = parsedUrl.hostname;
	const isHost = (host: string) => matchesHost(hostname, host);

	if (isHost("youtube.com") && parsedUrl.pathname.startsWith("/shorts/")) {
		return "youtube-shorts";
	}

	if (
		(isHost("youtube.com") &&
			parsedUrl.pathname === "/watch" &&
			parsedUrl.searchParams.has("v")) ||
		(isHost("youtu.be") && parsedUrl.pathname.length > 1)
	) {
		return "youtube";
	}

	if (
		isHost("docs.google.com") &&
		(parsedUrl.pathname === "/presentation" ||
			parsedUrl.pathname.startsWith("/presentation/"))
	) {
		return "google-slides";
	}

	const matched = SIMPLE_HOST_SERVICES.find(([host]) => isHost(host));
	return matched ? matched[1] : "other";
}

export function detectLinkType(node: Readonly<Link>): ServiceType {
	if (node.children?.[0]?.type === "inlineCode") return "skip";
	return detectUrlType(node.url);
}

export function extractTwitterId(url: string): string | null {
	const regex =
		/^https?:\/\/(?:www\.)?(?:x\.com|twitter\.com)\/[^/]+\/status\/(\d+)/;
	const match = regex.exec(url);
	return match?.[1] ?? null;
}

export function convertToGoogleSlidesEmbedUrl(url: string): string | null {
	const pubMatch = /\/presentation\/d\/e\/(2PACX-[a-zA-Z0-9_-]+)/.exec(url);
	if (pubMatch) {
		const presentationId = pubMatch[1];
		return `https://docs.google.com/presentation/d/e/${presentationId}/pubembed?start=false&loop=false&delayms=3000`;
	}

	const idMatch = /\/presentation\/d\/([a-zA-Z0-9_-]+)/.exec(url);
	if (idMatch && !url.includes("/e/")) {
		const presentationId = idMatch[1];
		if (url.includes("/embed") || url.includes("/pubembed")) {
			return url;
		}
		return `https://docs.google.com/presentation/d/${presentationId}/embed?start=false&loop=false&delayms=3000`;
	}

	return null;
}

export function extractCodepenSlugHash(url: string): string | null {
	const match = /\/pen\/([a-zA-Z0-9_-]+)/.exec(url);
	return match?.[1] ?? null;
}

export function extractNoteArticleId(url: string): string | null {
	const match = /note\.com\/[^/]+\/n\/([a-z0-9]+)/.exec(url);
	return match?.[1] ?? null;
}
