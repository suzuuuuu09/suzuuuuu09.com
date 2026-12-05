import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = resolve(packageDir, "dist");
const require = createRequire(import.meta.url);

function listJsFiles(dir: string): string[] {
	const results: string[] = [];
	for (const entry of readdirSync(dir)) {
		const fullPath = join(dir, entry);
		if (statSync(fullPath).isDirectory()) {
			results.push(...listJsFiles(fullPath));
		} else if (entry.endsWith(".js") || entry.endsWith(".cjs")) {
			results.push(fullPath);
		}
	}
	return results;
}

describe("portfolio-core built package contract", () => {
	test("non-/node subpaths contain zero node: built-ins, process.env, ogs, or undici", () => {
		const safeSubpaths = [
			"schema",
			"assets",
			"publication",
			"cjs/publication",
			"markdown",
			"browser",
		];
		const forbiddenPatterns = [
			/\bnode:/,
			/\bprocess\.env\b/,
			/open-graph-scraper/,
			/\bundici\b/,
			/@mixmark-io\/domino/,
			/\bsatteri\b/,
			/@bruits\/satteri/,
		];

		for (const subpath of safeSubpaths) {
			const subpathDir = join(distDir, subpath);
			const files = listJsFiles(subpathDir);
			assert.ok(files.length > 0, `Expected built JS files in ${subpath}`);
			for (const file of files) {
				const content = readFileSync(file, "utf8");
				for (const pattern of forbiddenPatterns) {
					assert.doesNotMatch(
						content,
						pattern,
						`${file} matched forbidden pattern ${pattern}`,
					);
				}
			}
			if (subpath === "markdown" || subpath === "browser") {
				for (const file of files) {
					const content = readFileSync(file, "utf8");
					assert.doesNotMatch(
						content,
						/\bfetch\(/,
						`${file} must not call fetch() directly`,
					);
				}
			}
		}
	});

	test("CJS build of /publication loads synchronously via require() for Obsidian compatibility", () => {
		const publicationCjs =
			require("@suzuuuuu09/portfolio-core/publication") as {
				getCollectionFrontmatterIssues: (
					collection: string,
					frontmatter: Record<string, unknown>,
				) => Array<{ code: string; message: string }>;
				hasDuplicateSlug: (options: Record<string, unknown>) => boolean;
				computePublicationTransition: (
					action: "publish" | "unpublish" | "update",
					frontmatter: Record<string, unknown>,
					options?: { now?: Date },
				) => { ok: boolean; frontmatter?: Record<string, unknown> };
			};

		const issues = publicationCjs.getCollectionFrontmatterIssues("blog", {
			title: "",
			slug: "ok",
		});
		assert.deepEqual(
			issues.map((issue) => issue.code),
			["frontmatter.title.missing"],
		);

		const result = publicationCjs.computePublicationTransition(
			"publish",
			{ title: "CJS", isPublish: false },
			{ now: new Date("2026-12-02T00:00:00Z") },
		);
		assert.equal(result.ok, true);
		assert.equal(result.frontmatter?.publishDate, "2026-12-02T09:00+09:00");
	});

	test("dist/node/index.d.ts keeps optional peers out of public types and exports SafeDispatcher.dispatch", () => {
		const nodeDts = readFileSync(join(distDir, "node", "index.d.ts"), "utf8");
		assert.doesNotMatch(
			nodeDts,
			/from\s+["'](?:undici|open-graph-scraper|@mixmark-io\/domino)["']/,
		);
		assert.match(
			nodeDts,
			/export interface SafeDispatcher[\s\S]*?\bdispatch\(/,
		);
	});
});
