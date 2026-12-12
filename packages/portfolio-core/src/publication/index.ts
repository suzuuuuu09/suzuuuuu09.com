export type ContentCollection = "blog" | "product";

export interface PublicationIssue {
	readonly code: string;
	readonly message: string;
}

export interface ContentReferenceIssue extends PublicationIssue {
	readonly code:
		| "reference.unresolved"
		| "reference.ambiguous"
		| "reference.draft";
	readonly target: string;
}

export interface PublicationEntry {
	readonly collection: ContentCollection | string;
	readonly filePath: string;
	readonly slug: unknown;
}

export interface DuplicateSlugOptions {
	readonly collection: ContentCollection | string;
	readonly filePath: string;
	readonly slug: unknown;
	readonly entries: readonly PublicationEntry[];
	readonly stripMarkdownExtension?: boolean;
}

export interface ContentReferenceEntry {
	readonly collection: ContentCollection | string;
	readonly filePath: string;
	readonly basename: string;
	readonly slug: string;
	readonly title: string;
	readonly isPublish: boolean;
}

export type PublicationAction = "publish" | "unpublish" | "update";

export type PublicationTransitionResult =
	| {
			readonly ok: true;
			readonly frontmatter: Record<string, unknown>;
			readonly timestamp: string;
	  }
	| {
			readonly ok: false;
			readonly reason: "not-published";
			readonly message: string;
	  };

export const DEFAULT_TIMEZONE_OFFSET_MINUTES = 540;

export const BLOG_CATEGORIES = ["tech", "idea", "private", "work"] as const;
export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

const blogCategories = new Set<string>(BLOG_CATEGORIES);
const contentCollections = new Set(["blog", "product"]);

function isDateValue(value: unknown): boolean {
	if (value instanceof Date) return !Number.isNaN(value.getTime());
	if (typeof value !== "string" && typeof value !== "number") return false;
	if (typeof value === "number" && !Number.isFinite(value)) return false;
	if (typeof value === "string" && value.trim() === "") return false;

	return !Number.isNaN(new Date(value).getTime());
}

function hasOptionalValue(value: unknown): boolean {
	return !(
		value === undefined ||
		value === null ||
		(typeof value === "string" && value.trim() === "")
	);
}

function getOptionalDateIssues(
	frontmatter: Readonly<Record<string, unknown>>,
	fields: ReadonlyArray<readonly [string, string]>,
): PublicationIssue[] {
	return fields.flatMap(([field, code]) => {
		const value = frontmatter[field];
		return hasOptionalValue(value) && !isDateValue(value)
			? [{ code, message: `${field}が有効な日付ではありません` }]
			: [];
	});
}

export function getRequiredFrontmatterIssues(
	frontmatter: Readonly<Record<string, unknown>>,
): PublicationIssue[] {
	const issues: PublicationIssue[] = [];

	if (
		typeof frontmatter.title !== "string" ||
		frontmatter.title.trim() === ""
	) {
		issues.push({
			code: "frontmatter.title.missing",
			message: "titleが設定されていません",
		});
	}

	if (typeof frontmatter.slug !== "string" || frontmatter.slug.trim() === "") {
		issues.push({
			code: "frontmatter.slug.missing",
			message: "slugが設定されていません",
		});
	}

	return issues;
}

export function hasProductMediaConflict(
	frontmatter: Readonly<Record<string, unknown>>,
): boolean {
	const hasThumbnail =
		typeof frontmatter.thumbnail === "string" &&
		frontmatter.thumbnail.trim() !== "";
	const hasCarousel =
		Array.isArray(frontmatter.carousel) &&
		frontmatter.carousel.length > 0 &&
		frontmatter.carousel.every(
			(item) => typeof item === "string" && item.trim() !== "",
		);

	return hasThumbnail === hasCarousel;
}

function getBlogFrontmatterIssues(
	frontmatter: Readonly<Record<string, unknown>>,
): PublicationIssue[] {
	const issues: PublicationIssue[] = [];
	const category = frontmatter.category;

	if (
		category !== undefined &&
		(typeof category !== "string" || !blogCategories.has(category))
	) {
		issues.push({
			code: "blog.category.invalid",
			message:
				"categoryが不正です。tech、idea、private、workのいずれかを指定してください",
		});
	}

	issues.push(
		...getOptionalDateIssues(frontmatter, [
			["publishDate", "blog.publish-date.invalid"],
			["updateDate", "blog.update-date.invalid"],
		]),
	);

	const careerDate = frontmatter.careerDate;
	const careerTitle = frontmatter.careerTitle;
	if (hasOptionalValue(careerDate) || hasOptionalValue(careerTitle)) {
		if (
			!isDateValue(careerDate) ||
			typeof careerTitle !== "string" ||
			careerTitle.trim() === ""
		) {
			issues.push({
				code: "blog.career.invalid",
				message:
					"careerDateとcareerTitleには有効な日付と空でない表示名をセットで指定してください",
			});
		}
	}

	return issues;
}

function getProductFrontmatterIssues(
	frontmatter: Readonly<Record<string, unknown>>,
): PublicationIssue[] {
	const issues: PublicationIssue[] = [];
	const { thumbnail, carousel } = frontmatter;

	if (
		thumbnail !== undefined &&
		thumbnail !== null &&
		typeof thumbnail !== "string"
	) {
		issues.push({
			code: "product.media-source.invalid",
			message: "thumbnailは文字列で指定してください",
		});
	}

	if (
		carousel !== undefined &&
		carousel !== null &&
		(!Array.isArray(carousel) ||
			carousel.some((item) => typeof item !== "string" || item.trim() === ""))
	) {
		issues.push({
			code: "product.carousel.invalid",
			message: "carouselは空でない文字列配列で指定してください",
		});
	}

	if (hasProductMediaConflict(frontmatter)) {
		issues.push({
			code: "product.media-source.invalid",
			message:
				"thumbnailまたは空でないcarouselのどちらか一方を指定してください",
		});
	}

	issues.push(
		...getOptionalDateIssues(frontmatter, [
			["publishDate", "product.publish-date.invalid"],
			["updateDate", "product.update-date.invalid"],
		]),
	);

	return issues;
}

export function getCollectionFrontmatterIssues(
	collection: ContentCollection | string,
	frontmatter: Readonly<Record<string, unknown>>,
): PublicationIssue[] {
	const issues = getRequiredFrontmatterIssues(frontmatter);
	const { tags, description, isPublish } = frontmatter;

	if (
		tags !== undefined &&
		tags !== null &&
		(!Array.isArray(tags) || tags.some((tag) => typeof tag !== "string"))
	) {
		issues.push({
			code: "frontmatter.tags.invalid",
			message: "tagsは文字列配列で指定してください",
		});
	}

	if (
		description !== undefined &&
		description !== null &&
		typeof description !== "string"
	) {
		issues.push({
			code: "frontmatter.description.invalid",
			message: "descriptionは文字列またはnullで指定してください",
		});
	}

	if (isPublish !== undefined && typeof isPublish !== "boolean") {
		issues.push({
			code: "frontmatter.is-publish.invalid",
			message: "isPublishは真偽値で指定してください",
		});
	}

	if (collection === "blog") {
		issues.push(...getBlogFrontmatterIssues(frontmatter));
	} else if (collection === "product") {
		issues.push(...getProductFrontmatterIssues(frontmatter));
	}

	return issues;
}

export function normalizeSlug(
	value: string,
	{ stripMarkdownExtension = false }: { stripMarkdownExtension?: boolean } = {},
): string {
	const normalize = (text: string) => {
		const trimmed = text.trim().replace(/^\/+/, "");
		return (
			stripMarkdownExtension ? trimmed.replace(/\.md$/i, "") : trimmed
		).toLocaleLowerCase();
	};

	try {
		return normalize(decodeURIComponent(String(value)));
	} catch {
		return normalize(String(value));
	}
}

export function hasDuplicateSlug({
	collection,
	filePath,
	slug,
	entries,
	stripMarkdownExtension = false,
}: DuplicateSlugOptions): boolean {
	if (typeof slug !== "string" || slug.trim() === "") return false;

	const normalizedSlug = normalizeSlug(slug, { stripMarkdownExtension });
	return entries.some(
		(entry) =>
			entry.collection === collection &&
			entry.filePath !== filePath &&
			typeof entry.slug === "string" &&
			entry.slug.trim() !== "" &&
			normalizeSlug(entry.slug, { stripMarkdownExtension }) === normalizedSlug,
	);
}

/**
 * Formats an instant in an explicit offset (default JST `+09:00`) so UTC Workers
 * produce identical timestamps to local Obsidian scripts.
 */
export function formatPublicationTimestamp(
	date: Date = new Date(),
	timeZoneOffsetMinutes: number = DEFAULT_TIMEZONE_OFFSET_MINUTES,
): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	const shifted = new Date(date.getTime() + timeZoneOffsetMinutes * 60_000);
	const sign = timeZoneOffsetMinutes >= 0 ? "+" : "-";
	const absOffset = Math.abs(timeZoneOffsetMinutes);
	const offsetHours = Math.floor(absOffset / 60);
	const offsetMinutes = absOffset % 60;

	return (
		`${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}` +
		`T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}` +
		`${sign}${pad(offsetHours)}:${pad(offsetMinutes)}`
	);
}

function stripFrontmatterAndCode(markdown: string): string {
	const withoutFrontmatter = markdown.replace(
		/^---\r?\n[\s\S]*?\r?\n---\r?\n?/,
		"",
	);
	return withoutFrontmatter
		.replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, "")
		.replace(/(?<!`)(`+)(?!`)(?:(?!\1)[\s\S])*?(?<!`)\1(?!`)/g, "");
}

function splitWikiTarget(value: string): string {
	const separator = value.indexOf("|");
	const rawTarget = (
		separator === -1 ? value : value.slice(0, separator)
	).trim();
	const hashIndex = rawTarget.indexOf("#");
	return (hashIndex === -1 ? rawTarget : rawTarget.slice(0, hashIndex)).trim();
}

function extractWikiTargets(markdown: string, pattern: RegExp): string[] {
	const source = stripFrontmatterAndCode(markdown);
	const targets: string[] = [];

	for (const match of source.matchAll(pattern)) {
		const target = splitWikiTarget(match[1] ?? "");
		if (target) targets.push(target);
	}

	return targets;
}

export function parseContentReferences(markdown: string): string[] {
	return extractWikiTargets(markdown, /(?<!!)\[\[([^\]]+?)\]\]/g);
}

export function parseMediaReferences(markdown: string): string[] {
	return extractWikiTargets(markdown, /!\[\[([^\]]+?)\]\]/g);
}

export function getFrontmatterMedia(
	frontmatter: Readonly<Record<string, unknown>>,
): string[] {
	const values: string[] = [];
	if (typeof frontmatter.thumbnail === "string") {
		values.push(frontmatter.thumbnail);
	}
	if (Array.isArray(frontmatter.carousel)) {
		for (const item of frontmatter.carousel) {
			if (typeof item === "string") values.push(item);
		}
	}

	return values.flatMap((value) => {
		const wikiTarget = value.trim().match(/^!\[\[([^\]]+?)\]\]$/);
		if (!wikiTarget) return [];
		const target = splitWikiTarget(wikiTarget[1] ?? "");
		return target ? [target] : [];
	});
}

function getEntryAliases(entry: ContentReferenceEntry): string[] {
	return [entry.slug, entry.title, entry.basename]
		.filter(Boolean)
		.map((value) => normalizeSlug(value, { stripMarkdownExtension: true }));
}

export function resolveContentReference(
	entries: readonly ContentReferenceEntry[],
	rawTarget: string,
	currentCollection: ContentCollection | string,
): ContentReferenceEntry[] {
	const normalized = normalizeSlug(rawTarget, {
		stripMarkdownExtension: true,
	});
	const parts = normalized.split("/");
	const explicitCollection =
		parts.length > 1 && contentCollections.has(parts[0] ?? "")
			? parts.shift()
			: null;
	const alias = parts.join("/");
	if (!alias) return [];

	const preferredCollection = explicitCollection || currentCollection;
	const preferred = entries.filter(
		(entry) =>
			entry.collection === preferredCollection &&
			getEntryAliases(entry).includes(alias),
	);

	if (preferred.length > 0 || explicitCollection) return preferred;
	return entries.filter((entry) => getEntryAliases(entry).includes(alias));
}

export function inspectContentReferences({
	collection,
	filePath,
	body,
	entries,
}: {
	collection: ContentCollection | string;
	filePath: string;
	body: string;
	entries: readonly ContentReferenceEntry[];
}): ContentReferenceIssue[] {
	const issues: ContentReferenceIssue[] = [];
	const seen = new Set<string>();

	const record = (issue: ContentReferenceIssue) => {
		const key = `${issue.code}:${issue.target}`;
		if (seen.has(key)) return;
		seen.add(key);
		issues.push(issue);
	};

	for (const rawTarget of parseContentReferences(body)) {
		const candidates = resolveContentReference(entries, rawTarget, collection);
		if (candidates.length === 0) {
			record({
				code: "reference.unresolved",
				target: rawTarget,
				message: `Content reference「${rawTarget}」を解決できません`,
			});
			continue;
		}
		if (candidates.length > 1) {
			record({
				code: "reference.ambiguous",
				target: rawTarget,
				message: `Content reference「${rawTarget}」の候補が複数あります`,
			});
			continue;
		}

		const target = candidates[0];
		if (target && target.filePath !== filePath && !target.isPublish) {
			record({
				code: "reference.draft",
				target: rawTarget,
				message: `Content reference「${rawTarget}」が下書きを指しています`,
			});
		}
	}

	return issues;
}

export function computePublicationTransition(
	action: PublicationAction,
	frontmatter: Readonly<Record<string, unknown>>,
	options: { now?: Date; timeZoneOffsetMinutes?: number } = {},
): PublicationTransitionResult {
	const timestamp = formatPublicationTimestamp(
		options.now ?? new Date(),
		options.timeZoneOffsetMinutes ?? DEFAULT_TIMEZONE_OFFSET_MINUTES,
	);
	const next = { ...frontmatter };
	const hadPublishedBefore =
		frontmatter.publishedOnce === true ||
		frontmatter.isPublish === true ||
		hasOptionalValue(frontmatter.publishDate);

	if (action === "unpublish") {
		next.isPublish = false;
		if (hadPublishedBefore) {
			next.publishedOnce = true;
		}
		return { ok: true, frontmatter: next, timestamp };
	}

	if (action === "publish") {
		next.isPublish = true;
		if (!hasOptionalValue(frontmatter.publishDate)) {
			next.publishDate = timestamp;
		}
		next.publishedOnce = true;
		return { ok: true, frontmatter: next, timestamp };
	}

	if (frontmatter.isPublish !== true) {
		return {
			ok: false,
			reason: "not-published",
			message: "下書きの記事には更新日を設定しません",
		};
	}

	next.updateDate = timestamp;
	next.publishedOnce = true;
	return { ok: true, frontmatter: next, timestamp };
}
