import { z } from "zod";
import {
	BLOG_CATEGORIES,
	type BlogCategory,
	hasProductMediaConflict,
} from "../publication/index.js";

export { BLOG_CATEGORIES, type BlogCategory };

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

const CAREER_PAIR_REFINEMENT = {
	message: "careerDateとcareerTitleはセットで指定してください",
	path: ["careerDate"],
};

const PRODUCT_MEDIA_REFINEMENT = {
	message: "thumbnail と carousel はどちらか一方のみ指定してください",
	path: ["thumbnail"],
};

const hasExclusiveProductMedia = (
	data: Readonly<Record<string, unknown>>,
): boolean => !hasProductMediaConflict(data);

const commonCollectionFields = {
	title: z.string(),
	author: optionalBlankStringSchema,
	slug: nonEmptyTrimmedStringSchema,
	tags: nullableDefaultTagsSchema,
	description: z.string().nullable().default(""),
	isPublish: z.boolean().default(false),
	publishDate: dateInputSchema,
	updateDate: optionalDateSchema,
};

const publicationOverrides = {
	title: nonEmptyTrimmedStringSchema,
	publishedOnce: z.boolean().optional(),
};

const blogSpecificFields = {
	emoji: optionalBlankStringSchema,
	category: z.enum(BLOG_CATEGORIES).optional(),
	careerDate: optionalDateSchema,
	careerTitle: optionalBlankStringSchema,
};

const productSpecificFields = {
	thumbnail: optionalBlankStringSchema,
	carousel: z.array(nonEmptyTrimmedStringSchema).nullable().optional(),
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

const baseBlogSchema = z.looseObject({
	...commonCollectionFields,
	...blogSpecificFields,
});

const baseProductSchema = z.looseObject({
	...commonCollectionFields,
	...productSpecificFields,
});

/**
 * Astro Content Collections compatible schema for `blog` entries.
 */
export const blogCollectionSchema = baseBlogSchema.refine(
	hasValidCareerPair,
	CAREER_PAIR_REFINEMENT,
);

/**
 * Astro Content Collections compatible schema for `product` entries.
 */
export const productCollectionSchema = baseProductSchema.refine(
	hasExclusiveProductMedia,
	PRODUCT_MEDIA_REFINEMENT,
);

/**
 * Strict Frontmatter schema validated before publishing a `blog` article.
 */
export const blogPublicationFrontmatterSchema = baseBlogSchema
	.extend(publicationOverrides)
	.refine(hasValidCareerPair, CAREER_PAIR_REFINEMENT);

/**
 * Strict Frontmatter schema validated before publishing a `product` article.
 */
export const productPublicationFrontmatterSchema = baseProductSchema
	.extend(publicationOverrides)
	.refine(hasExclusiveProductMedia, PRODUCT_MEDIA_REFINEMENT);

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
