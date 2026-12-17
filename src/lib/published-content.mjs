import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "@astrojs/markdown-remark";

const escapeGlob = (path) => path.replace(/([*?\[\]{}()!])/g, "\\$1");

// Production loads only published entries. Development also loads drafts, but skips
// drafts the collection schema rejects (CMS drafts may lack publishDate, slug, ...).
export function contentPatterns(directory, development = false, schema) {
	const published = [];
	const invalidDrafts = [];
	function visit(path, prefix = "") {
		for (const entry of readdirSync(path, { withFileTypes: true })) {
			const relative = prefix + entry.name;
			if (entry.isSymbolicLink())
				throw new Error("Content symlinks are forbidden");
			if (entry.isDirectory()) visit(join(path, entry.name), relative + "/");
			else if (entry.name.endsWith(".md")) {
				const { frontmatter } = parseFrontmatter(
					readFileSync(join(path, entry.name), "utf8"),
				);
				if (frontmatter.isPublish === true) {
					published.push(escapeGlob(relative));
				} else if (development && schema) {
					const result = schema.safeParse(frontmatter);
					if (!result.success) {
						invalidDrafts.push(escapeGlob(relative));
						console.warn(
							`[content] Skipping draft ${join(directory, relative)}: ${result.error.issues
								.map((issue) => `${issue.path.join(".")}: ${issue.message}`)
								.join("; ")}`,
						);
					}
				}
			}
		}
	}
	visit(directory);
	if (development) {
		return ["**/*.md", ...invalidDrafts.map((path) => `!${path}`)];
	}
	return published.length ? published : ["**/*.md", "!**/*.md"];
}
