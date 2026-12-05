import { z } from "zod";

export const BLOG_CATEGORIES = ["tech", "idea", "private", "work"] as const;
export type BlogCategory = (typeof BLOG_CATEGORIES)[number];

export const FIXED_PAGE_IDS = [
	"about.md",
	"profile.md",
	"privacy-policy.md",
] as const;
export type FixedPageId = (typeof FIXED_PAGE_IDS)[number];

function blankToUndefined(value: unknown): unknown {
	if (value === null || value === undefined) return undefined;
	if (typeof value === "string" && value.trim() === "") return undefined;
	return value;
}

const dateInputSchema = z
	.union([
		z.date(),
		z.string().trim().min(1),
		z.number().refine((num) => Number.isFinite(num)),
	])
	.pipe(z.coerce.date());

const optionalDateSchema = z.preprocess(
	blankToUndefined,
	dateInputSchema.optional(),
);

const optionalBlankStringSchema = z.preprocess(
	blankToUndefined,
	z.string().optional(),
);

const optionalDraftCategorySchema = z.preprocess(
	blankToUndefined,
	z.enum(BLOG_CATEGORIES).optional(),
);

const nullableDefaultTagsSchema = z.preprocess(
	(val) => val ?? [],
	z.array(z.string()),
);

const optionalNullableTagsSchema = z.preprocess(
	(val) => (val === null ? undefined : val),
	z.array(z.string()).optional(),
);

const nonEmptyTrimmedStringSchema = z.string().trim().min(1);

function hasValidCareerPair(data: {
	careerDate?: Date;
	careerTitle?: string;
}): boolean {
	return (data.careerDate === undefined) === (data.careerTitle === undefined);
}

function hasExclusiveProductMedia(data: {
	thumbnail?: string | null;
	carousel?: string[] | null;
}): boolean {
	const hasThumbnail =
		typeof data.thumbnail === "string" && data.thumbnail.trim() !== "";
	const hasCarousel =
		Array.isArray(data.carousel) &&
		data.carousel.length > 0 &&
		data.carousel.every(
			(item) => typeof item === "string" && item.trim() !== "",
		);
	return hasThumbnail !== hasCarousel;
}

const commonCollectionFields = {
	title: z.string(),
	author: optionalBlankStringSchema,
	slug: nonEmptyTrimmedStringSchema,
	tags: nullableDefaultTagsSchema,
	description: z.string().nullable().default(""),
	isPublish: z.boolean().default(false),
};

const commonPublicationFields = {
	title: nonEmptyTrimmedStringSchema,
	author: optionalBlankStringSchema,
	slug: nonEmptyTrimmedStringSchema,
	tags: nullableDefaultTagsSchema,
	description: z.string().nullable().default(""),
	isPublish: z.boolean().default(false),
	publishDate: dateInputSchema,
	updateDate: optionalDateSchema,
	publishedOnce: z.boolean().optional(),
};

const commonDraftFields = {
	title: z.string().nullable().optional(),
	author: z.string().nullable().optional(),
	slug: z.string().nullable().optional(),
	tags: optionalNullableTagsSchema,
	description: z.string().nullable().optional(),
	isPublish: z.boolean().optional(),
	publishDate: optionalDateSchema,
	updateDate: optionalDateSchema,
	publishedOnce: z.boolean().optional(),
};

/**
 * Astro Content Collections compatible schema for `blog` entries.
 */
export const blogCollectionSchema = z
	.looseObject({
		...commonCollectionFields,
		publishDate: dateInputSchema,
		updateDate: optionalDateSchema,
		emoji: optionalBlankStringSchema,
		category: z.enum(BLOG_CATEGORIES).optional(),
		careerDate: optionalDateSchema,
		careerTitle: optionalBlankStringSchema,
	})
	.refine(hasValidCareerPair, {
		message: "careerDateとcareerTitleはセットで指定してください",
		path: ["careerDate"],
	});

/**
 * Astro Content Collections compatible schema for `product` entries.
 */
export const productCollectionSchema = z
	.looseObject({
		...commonCollectionFields,
		publishDate: dateInputSchema,
		updateDate: optionalDateSchema,
		thumbnail: optionalBlankStringSchema,
		carousel: z.array(nonEmptyTrimmedStringSchema).nullable().optional(),
	})
	.refine(hasExclusiveProductMedia, {
		message: "thumbnail と carousel はどちらか一方のみ指定してください",
		path: ["thumbnail"],
	});

/**
 * Strict Frontmatter schema validated before publishing a `blog` article.
 */
export const blogPublicationFrontmatterSchema = z
	.looseObject({
		...commonPublicationFields,
		emoji: optionalBlankStringSchema,
		category: z.enum(BLOG_CATEGORIES).optional(),
		careerDate: optionalDateSchema,
		careerTitle: optionalBlankStringSchema,
	})
	.refine(hasValidCareerPair, {
		message: "careerDateとcareerTitleはセットで指定してください",
		path: ["careerDate"],
	});

/**
 * Strict Frontmatter schema validated before publishing a `product` article.
 */
export const productPublicationFrontmatterSchema = z
	.looseObject({
		...commonPublicationFields,
		thumbnail: optionalBlankStringSchema,
		carousel: z.array(nonEmptyTrimmedStringSchema).nullable().optional(),
	})
	.refine(hasExclusiveProductMedia, {
		message: "thumbnail と carousel はどちらか一方のみ指定してください",
		path: ["thumbnail"],
	});

/**
 * Permissive draft schema for editing `blog` articles before publish-time fields exist.
 */
export const blogDraftFrontmatterSchema = z.looseObject({
	...commonDraftFields,
	emoji: optionalBlankStringSchema,
	category: optionalDraftCategorySchema,
	careerDate: optionalDateSchema,
	careerTitle: optionalBlankStringSchema,
});

/**
 * Permissive draft schema for editing `product` entries before publish-time fields exist.
 */
export const productDraftFrontmatterSchema = z.looseObject({
	...commonDraftFields,
	thumbnail: z.string().nullable().optional(),
	carousel: z.array(z.string()).nullable().optional(),
});

/**
 * Frontmatter schema for standalone fixed pages (`about.md`, `profile.md`, `privacy-policy.md`).
 * Unlike collection articles, fixed pages only type-check optional `title`, `publishDate`, and `updateDate`.
 */
export const fixedPageFrontmatterSchema = z.looseObject({
	title: z.string().nullable().optional(),
	publishDate: optionalDateSchema,
	updateDate: optionalDateSchema,
});

export type BlogCollectionFrontmatter = z.infer<typeof blogCollectionSchema>;
export type ProductCollectionFrontmatter = z.infer<
	typeof productCollectionSchema
>;
export type BlogPublicationFrontmatter = z.infer<
	typeof blogPublicationFrontmatterSchema
>;
export type ProductPublicationFrontmatter = z.infer<
	typeof productPublicationFrontmatterSchema
>;
export type BlogDraftFrontmatter = z.infer<typeof blogDraftFrontmatterSchema>;
export type ProductDraftFrontmatter = z.infer<
	typeof productDraftFrontmatterSchema
>;
export type FixedPageFrontmatter = z.infer<typeof fixedPageFrontmatterSchema>;
