import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("portfolio-core/styles", () => {
	test("dist/styles/index.css exports standalone CSS with light/dark theme tokens and zero Panda syntax", () => {
		const css = readFileSync(
			resolve(packageDir, "dist/styles/index.css"),
			"utf8",
		);

		assert.match(css, /:root\s*\{[^}]*--sz-bg:\s*#faf8ff;/s);
		assert.match(
			css,
			/\[data-theme="dark"\],\s*\.dark\s*\{[^}]*--sz-bg:\s*#1a1625;/s,
		);
		assert.match(css, /\.markdown-content\b/);
		assert.match(css, /\[data-theme="dark"\]/);
		assert.match(css, /\.dark\b/);
		assert.match(css, /\.markdown-content \[data-callout\]/);
		assert.match(css, /\.link-card\b/);
		assert.doesNotMatch(css, /\{colors\./);
		assert.doesNotMatch(css, /@pandacss/);
	});
});
