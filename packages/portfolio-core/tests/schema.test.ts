import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	BLOG_CATEGORIES,
	blogCollectionSchema,
	blogDraftFrontmatterSchema,
	blogPublicationFrontmatterSchema,
	FIXED_PAGE_IDS,
	fixedPageFrontmatterSchema,
	productCollectionSchema,
	productDraftFrontmatterSchema,
	productPublicationFrontmatterSchema,
} from "../src/schema/index.ts";

describe("portfolio-core/schema", () => {
	test("exposes collection constants and fixed page IDs", () => {
		assert.deepEqual(BLOG_CATEGORIES, ["tech", "idea", "private", "work"]);
		assert.deepEqual(FIXED_PAGE_IDS, [
			"about.md",
			"profile.md",
			"privacy-policy.md",
		]);
	});

	test("draft schemas allow missing publish fields and preserve unknown keys", () => {
		const parsedBlog = blogDraftFrontmatterSchema.parse({
			title: "",
			isPublish: false,
			publishDate: "",
			unknownCustomField: { nested: "keep-me" },
		});
		assert.equal(parsedBlog.unknownCustomField.nested, "keep-me");

		const parsedProduct = productDraftFrontmatterSchema.parse({
			title: "WIP Product",
			extraFlag: 42,
		});
		assert.equal(parsedProduct.extraFlag, 42);
	});

	test("draft schemas still reject invalid types on filled fields", () => {
		assert.equal(
			blogDraftFrontmatterSchema.safeParse({ category: "invalid" }).success,
			false,
		);
		assert.equal(
			blogDraftFrontmatterSchema.safeParse({ publishDate: "not-a-date" })
				.success,
			false,
		);
		assert.equal(
			blogDraftFrontmatterSchema.safeParse({ isPublish: "true" }).success,
			false,
		);
		assert.equal(
			productDraftFrontmatterSchema.safeParse({ carousel: ["ok.webp", 123] })
				.success,
			false,
		);
	});

	test("publication schemas enforce required fields, career pairing, product XOR, and preserve unknown keys", () => {
		const validBlog = blogPublicationFrontmatterSchema.parse({
			title: "Published Post",
			slug: "published-post",
			publishDate: "2026-12-02T10:00+09:00",
			isPublish: true,
			category: "tech",
			careerDate: "",
			careerTitle: "  ",
			customMeta: "keep",
		});
		assert.equal(validBlog.customMeta, "keep");
		assert.ok(validBlog.publishDate instanceof Date);

		assert.equal(
			blogPublicationFrontmatterSchema.safeParse({
				title: "No Date",
				slug: "no-date",
			}).success,
			false,
		);
		assert.equal(
			blogPublicationFrontmatterSchema.safeParse({
				title: "Missing Pair Title",
				slug: "missing-pair-title",
				publishDate: "2026-12-02",
				careerDate: "2026-12-02",
				careerTitle: "   ",
			}).success,
			false,
		);
		assert.equal(
			blogPublicationFrontmatterSchema.safeParse({
				title: "Missing Pair Date",
				slug: "missing-pair-date",
				publishDate: "2026-12-02",
				careerTitle: "Milestone",
			}).success,
			false,
		);
		assert.equal(
			blogPublicationFrontmatterSchema.safeParse({
				title: "Invalid Career Date",
				slug: "invalid-career-date",
				publishDate: "2026-12-02",
				careerDate: false,
				careerTitle: "Milestone",
			}).success,
			false,
		);

		assert.equal(
			productPublicationFrontmatterSchema.safeParse({
				title: "Product",
				slug: "product",
				publishDate: "2026-12-02",
				thumbnail: "",
				carousel: ["one.webp"],
			}).success,
			true,
		);
		assert.equal(
			productPublicationFrontmatterSchema.safeParse({
				title: "Product",
				slug: "product",
				publishDate: "2026-12-02",
				thumbnail: "thumb.webp",
				carousel: ["one.webp"],
			}).success,
			false,
		);
		assert.equal(
			productPublicationFrontmatterSchema.safeParse({
				title: "Product",
				slug: "product",
				publishDate: "2026-12-02",
				thumbnail: "   ",
				carousel: [],
			}).success,
			false,
		);
		assert.equal(
			productPublicationFrontmatterSchema.safeParse({
				title: "Product",
				slug: "product",
				publishDate: "2026-12-02",
				carousel: [""],
			}).success,
			false,
		);
		assert.equal(
			blogPublicationFrontmatterSchema.safeParse({
				title: "Post",
				slug: "post",
				publishDate: "2026-12-02",
				category: "",
			}).success,
			false,
		);
	});

	test("collection schemas match Astro content config defaults and preserve unknown keys", () => {
		const blog = blogCollectionSchema.parse({
			title: "Astro Post",
			slug: "astro-post",
			publishDate: "2026-12-02",
			author: null,
			emoji: null,
			tags: null,
			description: null,
			customKey: "preserved",
		});
		assert.equal(blog.author, undefined);
		assert.equal(blog.emoji, undefined);
		assert.deepEqual(blog.tags, []);
		assert.equal(blog.description, null);
		assert.equal(blog.isPublish, false);
		assert.equal(blog.customKey, "preserved");

		const blankMetaBlog = blogCollectionSchema.parse({
			title: "Astro Blank Meta",
			slug: "astro-blank-meta",
			publishDate: "2026-12-02",
			author: "   ",
			emoji: "",
		});
		assert.equal(blankMetaBlog.author, undefined);
		assert.equal(blankMetaBlog.emoji, undefined);

		const product = productCollectionSchema.parse({
			title: "Astro Product",
			slug: "astro-product",
			publishDate: "2026-12-02",
			thumbnail: "thumb.webp",
		});
		assert.equal(product.thumbnail, "thumb.webp");

		const blankThumbWithCarousel = productCollectionSchema.parse({
			title: "Carousel Product",
			slug: "carousel-product",
			publishDate: "2026-12-02",
			thumbnail: "",
			carousel: ["one.webp"],
		});
		assert.equal(blankThumbWithCarousel.thumbnail, undefined);

		assert.equal(
			productCollectionSchema.safeParse({
				title: "Blank Media Product",
				slug: "blank-media",
				publishDate: "2026-12-02",
				thumbnail: "",
			}).success,
			false,
		);
		assert.equal(
			productCollectionSchema.safeParse({
				title: "Invalid Carousel Item",
				slug: "invalid-carousel",
				publishDate: "2026-12-02",
				thumbnail: "thumb.webp",
				carousel: [""],
			}).success,
			false,
		);
		assert.equal(
			blogCollectionSchema.safeParse({
				title: "Blank Slug",
				slug: "   ",
				publishDate: "2026-12-02",
			}).success,
			false,
		);
		assert.equal(
			productCollectionSchema.safeParse({
				title: "Blank Slug",
				slug: "",
				publishDate: "2026-12-02",
				thumbnail: "thumb.webp",
			}).success,
			false,
		);
	});

	test("fixedPageFrontmatterSchema does not require isPublish or slug and preserves unknown fields", () => {
		const page = fixedPageFrontmatterSchema.parse({
			title: "Privacy Policy",
			publishDate: "2026-12-02",
			layout: "custom",
		});
		assert.equal(page.title, "Privacy Policy");
		assert.equal(page.layout, "custom");

		assert.equal(fixedPageFrontmatterSchema.safeParse({}).success, true);
		assert.equal(
			fixedPageFrontmatterSchema.safeParse({ updateDate: "not-a-date" })
				.success,
			false,
		);
	});
});
