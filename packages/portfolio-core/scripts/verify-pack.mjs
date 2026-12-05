import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packDir = mkdtempSync(join(tmpdir(), "portfolio-core-pack-"));

const forbiddenSegments = [
	".env",
	".obsidian",
	"src/",
	"tests/",
	"scripts/",
	"src/content",
	"node_modules",
];

try {
	const rawOutput = execFileSync(
		"pnpm",
		["pack", "--json", "--pack-destination", packDir],
		{
			cwd: packageDir,
			encoding: "utf8",
			shell: process.platform === "win32",
		},
	);
	const parsed = JSON.parse(rawOutput);
	const manifest = Array.isArray(parsed) ? parsed[0] : parsed;
	const files = (manifest.files ?? []).map((entry) => entry.path);

	assert.ok(files.length > 0, "Packed tarball must not be empty");
	assert.ok(
		files.includes("package.json"),
		"Tarball must include package.json",
	);
	assert.ok(files.includes("LICENSE"), "Tarball must include LICENSE");
	assert.ok(files.includes("README.md"), "Tarball must include README.md");
	assert.ok(
		files.includes("dist/styles/index.css"),
		"Tarball must include dist/styles/index.css",
	);
	assert.ok(
		files.includes("dist/cjs/publication/index.js"),
		"Tarball must include dist/cjs/publication/index.js",
	);

	for (const filePath of files) {
		const allowed =
			filePath === "package.json" ||
			filePath === "LICENSE" ||
			filePath === "README.md" ||
			filePath.startsWith("dist/");
		assert.ok(allowed, `Unexpected file in tarball: ${filePath}`);
		for (const forbidden of forbiddenSegments) {
			assert.ok(
				!filePath.includes(forbidden),
				`Forbidden segment "${forbidden}" in packed file: ${filePath}`,
			);
		}
	}

	const licenseText = readFileSync(join(packageDir, "LICENSE"), "utf8");
	assert.match(licenseText, /Apache License/);
	console.log(`verify:pack passed (${files.length} files verified)`);
} finally {
	rmSync(packDir, { recursive: true, force: true });
}
