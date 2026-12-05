import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
	buildThumbnailUrl,
	cleanAssetPath,
	DEFAULT_PUBLIC_ASSET_BASE_URL,
	resolveAssetUrl,
	resolveMediaUrl,
} from "../src/assets/index.ts";

describe("portfolio-core/assets", () => {
	test("cleanAssetPath strips Obsidian embed delimiters", () => {
		assert.equal(cleanAssetPath("![[photo.webp]]"), "photo.webp");
		assert.equal(
			cleanAssetPath("![[assets/nested/photo.webp]]"),
			"assets/nested/photo.webp",
		);
		assert.equal(cleanAssetPath("plain.webp"), "plain.webp");
	});

	test("buildThumbnailUrl resolves public R2 URLs for images and preserves direct HTTP URLs", () => {
		assert.equal(
			DEFAULT_PUBLIC_ASSET_BASE_URL,
			"https://content.suzuuuuu09.com",
		);
		assert.equal(buildThumbnailUrl(""), "");
		assert.equal(
			buildThumbnailUrl("https://example.com/thumb.webp"),
			"https://example.com/thumb.webp",
		);
		assert.equal(
			buildThumbnailUrl("![[thumb.webp]]"),
			"https://content.suzuuuuu09.com/assets/thumb.webp",
		);
		assert.equal(
			buildThumbnailUrl("assets/nested/thumb.webp"),
			"https://content.suzuuuuu09.com/assets/nested/thumb.webp",
		);
		assert.equal(buildThumbnailUrl("clip.mp4"), "clip.mp4");
	});

	test("resolveMediaUrl resolves both image and video paths and supports baseUrl or custom resolver DI", () => {
		assert.equal(
			resolveMediaUrl("clip.mp4"),
			"https://content.suzuuuuu09.com/assets/clip.mp4",
		);
		assert.equal(
			resolveMediaUrl('a&"b.webp', { baseUrl: "https://preview.local/" }),
			'https://preview.local/assets/a&"b.webp',
		);
		assert.equal(
			resolveAssetUrl("![[draft.webp]]", {
				resolveAssetUrl: (assetKey) =>
					`/api/assets/draft?key=${encodeURIComponent(assetKey)}`,
			}),
			"/api/assets/draft?key=assets%2Fdraft.webp",
		);
		assert.equal(
			resolveMediaUrl("nested/not-assets.webp"),
			"nested/not-assets.webp",
		);
	});
});
