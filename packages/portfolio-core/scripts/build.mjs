import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(packageDir, "dist");
const tscBin = resolve(
	packageDir,
	"node_modules/.bin",
	process.platform === "win32" ? "tsc.cmd" : "tsc",
);

rmSync(distDir, { recursive: true, force: true });

execFileSync(tscBin, ["-p", "tsconfig.build.json"], {
	cwd: packageDir,
	stdio: "inherit",
});
execFileSync(tscBin, ["-p", "tsconfig.cjs.json"], {
	cwd: packageDir,
	stdio: "inherit",
});

mkdirSync(join(distDir, "cjs"), { recursive: true });
writeFileSync(
	join(distDir, "cjs", "package.json"),
	`${JSON.stringify({ type: "commonjs" }, null, "\t")}\n`,
);

const styleParts = [
	"src/styles/tokens.css",
	"src/styles/markdown.css",
	"src/styles/embed.css",
	"src/styles/callout.css",
].map((relativePath) =>
	readFileSync(join(packageDir, relativePath), "utf8").trimEnd(),
);

mkdirSync(join(distDir, "styles"), { recursive: true });
writeFileSync(
	join(distDir, "styles", "index.css"),
	`${styleParts.join("\n\n")}\n`,
);
