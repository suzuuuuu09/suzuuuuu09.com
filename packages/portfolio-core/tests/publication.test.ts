import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	computePublicationTransition,
	DEFAULT_TIMEZONE_OFFSET_MINUTES,
	formatPublicationTimestamp,
	getCollectionFrontmatterIssues,
	getFrontmatterMedia,
	hasDuplicateSlug,
	hasProductMediaConflict,
	inspectContentReferences,
	normalizeSlug,
	parseContentReferences,
	parseMediaReferences,
	resolveContentReference,
} from "../src/publication/index.ts";

describe("portfolio-core/publication", () => {
	test("validates frontmatter issues and product media XOR treating blank thumbnail as unset", () => {
		assert.equal(
			hasProductMediaConflict({ thumbnail: "", carousel: ["a.webp"] }),
			false,
		);
		assert.equal(
			hasProductMediaConflict({ thumbnail: "  ", carousel: [] }),
			true,
		);
		assert.deepEqual(
			getCollectionFrontmatterIssues("product", {
				title: "Product",
				slug: "product",
				thumbnail: "thumb.webp",
				carousel: [""],
			}).map((issue) => issue.code),
			["product.carousel.invalid"],
		);

		const issues = getCollectionFrontmatterIssues("blog", {
			title: "",
			slug: "",
			category: "unknown",
			publishDate: "not-a-date",
			careerDate: false,
			careerTitle: "Milestone",
		});
		assert.deepEqual(
			issues.map((issue) => issue.code),
			[
				"frontmatter.title.missing",
				"frontmatter.slug.missing",
				"blog.category.invalid",
				"blog.publish-date.invalid",
				"blog.career.invalid",
			],
		);
	});

	test("detects duplicate slugs inside the same collection after normalization", () => {
		assert.equal(
			normalizeSlug("/Blog-Post.MD", { stripMarkdownExtension: true }),
			"blog-post",
		);
		assert.equal(
			hasDuplicateSlug({
				collection: "blog",
				filePath: "blog/new.md",
				slug: "Hello",
				stripMarkdownExtension: true,
				entries: [
					{ collection: "blog", filePath: "blog/old.md", slug: "hello.md" },
					{ collection: "product", filePath: "product/p.md", slug: "hello" },
				],
			}),
			true,
		);
		assert.equal(
			hasDuplicateSlug({
				collection: "blog",
				filePath: "blog/new.md",
				slug: "Hello",
				stripMarkdownExtension: true,
				entries: [
					{ collection: "product", filePath: "product/p.md", slug: "hello" },
				],
			}),
			false,
		);

		const sameNameAsCollection = resolveContentReference(
			[
				{
					collection: "blog",
					filePath: "blog/blog.md",
					basename: "blog",
					slug: "blog",
					title: "Blog Note",
					isPublish: true,
				},
			],
			"blog",
			"blog",
		);
		assert.equal(sameNameAsCollection.length, 1);
		assert.equal(sameNameAsCollection[0]?.filePath, "blog/blog.md");
	});

	test("formats publication timestamps deterministically in JST by default", () => {
		assert.equal(DEFAULT_TIMEZONE_OFFSET_MINUTES, 540);
		const instant = new Date("2026-12-02T00:05:00.000Z");
		assert.equal(formatPublicationTimestamp(instant), "2026-12-02T09:05+09:00");
		assert.equal(
			formatPublicationTimestamp(instant, 0),
			"2026-12-02T00:05+00:00",
		);
	});

	test("parses content and media references while ignoring frontmatter and code blocks", () => {
		const markdown = [
			"---",
			"title: Ignore [[in-frontmatter]]",
			"---",
			"Body link [[target-a|Alias A]] and section [[blog/target-b#sec]].",
			"Media ![[photo.webp|400x300]] and ![[assets/clip.mp4]].",
			"`inline [[ignored]] ![[ignored.png]]` and ``multi `[[ignored-2]]` end``",
			"```md",
			"[[fenced-ignored]] ![[fenced.png]]",
			"```",
		].join("\n");

		assert.deepEqual(parseContentReferences(markdown), [
			"target-a",
			"blog/target-b",
		]);
		assert.deepEqual(parseMediaReferences(markdown), [
			"photo.webp",
			"assets/clip.mp4",
		]);
		assert.deepEqual(
			getFrontmatterMedia({
				thumbnail: "![[cover.webp]]",
				carousel: ["![[slide-1.webp|600]]", "direct-path.webp"],
			}),
			["cover.webp", "slide-1.webp"],
		);
	});

	test("inspectContentReferences flags unresolved, ambiguous, and draft references", () => {
		const issues = inspectContentReferences({
			collection: "blog",
			filePath: "blog/current.md",
			body: "Link [[missing]], [[dup]], [[draft-post]], [[self-post]].",
			entries: [
				{
					collection: "blog",
					filePath: "blog/current.md",
					basename: "current",
					slug: "self-post",
					title: "Current",
					isPublish: false,
				},
				{
					collection: "blog",
					filePath: "blog/draft.md",
					basename: "draft",
					slug: "draft-post",
					title: "Draft Post",
					isPublish: false,
				},
				{
					collection: "product",
					filePath: "product/one.md",
					basename: "one",
					slug: "dup",
					title: "One",
					isPublish: true,
				},
				{
					collection: "product",
					filePath: "product/two.md",
					basename: "two",
					slug: "dup",
					title: "Two",
					isPublish: true,
				},
			],
		});

		assert.deepEqual(
			issues.map((issue) => [issue.code, issue.target]),
			[
				["reference.unresolved", "missing"],
				["reference.ambiguous", "dup"],
				["reference.draft", "draft-post"],
			],
		);
	});

	test("computePublicationTransition preserves publishDate across unpublish/republish and never marks unpublished draft as publishedOnce", () => {
		const firstNow = new Date("2026-12-02T01:00:00Z");
		const updateNow = new Date("2026-12-03T02:30:00Z");

		const unpublishFreshDraft = computePublicationTransition(
			"unpublish",
			{ title: "Fresh Draft", isPublish: false },
			{ now: firstNow },
		);
		assert.equal(unpublishFreshDraft.ok, true);
		if (!unpublishFreshDraft.ok) return;
		assert.equal(unpublishFreshDraft.frontmatter.publishedOnce, undefined);

		const publishAfterDraftUnpublish = computePublicationTransition(
			"publish",
			unpublishFreshDraft.frontmatter,
			{ now: firstNow },
		);
		assert.equal(publishAfterDraftUnpublish.ok, true);
		if (!publishAfterDraftUnpublish.ok) return;
		assert.equal(
			publishAfterDraftUnpublish.frontmatter.publishDate,
			"2026-12-02T10:00+09:00",
		);

		const legacyPublished = computePublicationTransition(
			"publish",
			{ title: "Legacy", publishDate: "2025-01-01T00:00+09:00" },
			{ now: updateNow },
		);
		assert.equal(legacyPublished.ok, true);
		if (!legacyPublished.ok) return;
		assert.equal(
			legacyPublished.frontmatter.publishDate,
			"2025-01-01T00:00+09:00",
		);

		const firstPublish = computePublicationTransition(
			"publish",
			{ title: "Post", isPublish: false, customField: "keep" },
			{ now: firstNow },
		);
		assert.equal(firstPublish.ok, true);
		if (!firstPublish.ok) return;
		assert.equal(firstPublish.frontmatter.isPublish, true);
		assert.equal(firstPublish.frontmatter.publishedOnce, true);
		assert.equal(
			firstPublish.frontmatter.publishDate,
			"2026-12-02T10:00+09:00",
		);
		assert.equal(firstPublish.frontmatter.customField, "keep");

		const unpublished = computePublicationTransition(
			"unpublish",
			firstPublish.frontmatter,
			{ now: updateNow },
		);
		assert.equal(unpublished.ok, true);
		if (!unpublished.ok) return;
		assert.equal(unpublished.frontmatter.isPublish, false);
		assert.equal(unpublished.frontmatter.publishDate, "2026-12-02T10:00+09:00");

		const draftUpdateRejected = computePublicationTransition(
			"update",
			unpublished.frontmatter,
			{ now: updateNow },
		);
		assert.equal(draftUpdateRejected.ok, false);

		const republished = computePublicationTransition(
			"publish",
			unpublished.frontmatter,
			{ now: updateNow },
		);
		assert.equal(republished.ok, true);
		if (!republished.ok) return;
		assert.equal(republished.frontmatter.publishDate, "2026-12-02T10:00+09:00");

		const updated = computePublicationTransition(
			"update",
			republished.frontmatter,
			{ now: updateNow },
		);
		assert.equal(updated.ok, true);
		if (!updated.ok) return;
		assert.equal(updated.frontmatter.updateDate, "2026-12-03T11:30+09:00");
		assert.equal(updated.frontmatter.customField, "keep");

		const republishMissingDate = computePublicationTransition(
			"publish",
			{ isPublish: false, publishedOnce: true, publishDate: "" },
			{ now: updateNow },
		);
		assert.equal(republishMissingDate.ok, true);
		if (!republishMissingDate.ok) return;
		assert.equal(
			republishMissingDate.frontmatter.publishDate,
			"2026-12-03T11:30+09:00",
		);

		const publishAlreadyTrueWithoutDate = computePublicationTransition(
			"publish",
			{ isPublish: true },
			{ now: updateNow },
		);
		assert.equal(publishAlreadyTrueWithoutDate.ok, true);
		if (!publishAlreadyTrueWithoutDate.ok) return;
		assert.equal(
			publishAlreadyTrueWithoutDate.frontmatter.publishDate,
			"2026-12-03T11:30+09:00",
		);
	});
});
