import assert from "node:assert/strict";
import test from "node:test";
import { repositoriesSchema } from "../src/lib/repositories";

const repository = {
	name: "api.suzuuuuu09.com",
	description: null,
	url: "https://github.com/suzuuuuu09/api.suzuuuuu09.com",
	homepageUrl: "https://api.suzuuuuu09.com",
	primaryLanguage: { name: "TypeScript", color: "#3178c6" },
	stargazerCount: 1,
	topics: ["hono"],
	updatedAt: "2026-12-20T00:00:00Z",
};

test("repositories keep valid links and drop fields that are not displayed", () => {
	assert.deepEqual(
		repositoriesSchema.parse({
			pinned: [{ ...repository, isPrivate: false }],
			repositories: [repository],
		}),
		{ pinned: [repository], repositories: [repository] },
	);
});

test("unusable homepage URLs and colors become null instead of hiding the list", () => {
	for (const homepageUrl of ["", "javascript:alert(1)", "example.com"]) {
		const { pinned } = repositoriesSchema.parse({
			pinned: [
				{
					...repository,
					homepageUrl,
					primaryLanguage: { name: "TypeScript", color: "url(x)" },
				},
			],
			repositories: [],
		});
		assert.equal(pinned[0].homepageUrl, null);
		assert.deepEqual(pinned[0].primaryLanguage, {
			name: "TypeScript",
			color: null,
		});
	}
});

test("repository links outside github.com and malformed values are rejected", () => {
	for (const invalid of [
		{ url: "javascript:alert(1)" },
		{ url: "https://github.com.example.com/suzuuuuu09/repo" },
		{ stargazerCount: -1 },
		{ updatedAt: "yesterday" },
	]) {
		assert.equal(
			repositoriesSchema.safeParse({
				pinned: [],
				repositories: [{ ...repository, ...invalid }],
			}).success,
			false,
		);
	}
});
