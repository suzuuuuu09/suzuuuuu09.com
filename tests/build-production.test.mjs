import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";

test("production only passes content credentials to fetch and strips dotenv keys from install", async () => {
	const original = childProcess.execFileSync;
	const originalToken = process.env.PORTFOLIO_CONTENT_TOKEN;
	const originalDotenvKey = process.env.DOTENV_PRIVATE_KEY;
	const originalDotenvProdKey = process.env.DOTENV_PRIVATE_KEY_PRODUCTION;
	const calls = [];
	process.env.PORTFOLIO_CONTENT_TOKEN = "SYNTHETIC_PRODUCTION_TOKEN";
	process.env.DOTENV_PRIVATE_KEY = "SYNTHETIC_DOTENV_KEY";
	process.env.DOTENV_PRIVATE_KEY_PRODUCTION = "SYNTHETIC_DOTENV_PROD_KEY";
	try {
		childProcess.execFileSync = (command, args, options) => {
			calls.push([command, args]);
			const isInstall = command === "pnpm" && args[0] === "install";
			const isFetch = command === process.execPath;
			assert.equal(
				options.env.PORTFOLIO_CONTENT_TOKEN,
				isFetch ? "SYNTHETIC_PRODUCTION_TOKEN" : undefined,
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEY,
				isInstall ? undefined : "SYNTHETIC_DOTENV_KEY",
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEY_PRODUCTION,
				isInstall ? undefined : "SYNTHETIC_DOTENV_PROD_KEY",
			);
		};
		syncBuiltinESMExports();
		await import("../scripts/build-production.mjs");
		assert.deepEqual(calls, [
			["pnpm", ["install", "--frozen-lockfile"]],
			[process.execPath, ["scripts/fetch-private-content.mjs"]],
			["pnpm", ["run", "build"]],
		]);
	} finally {
		childProcess.execFileSync = original;
		syncBuiltinESMExports();
		if (originalToken === undefined) delete process.env.PORTFOLIO_CONTENT_TOKEN;
		else process.env.PORTFOLIO_CONTENT_TOKEN = originalToken;
		if (originalDotenvKey === undefined) delete process.env.DOTENV_PRIVATE_KEY;
		else process.env.DOTENV_PRIVATE_KEY = originalDotenvKey;
		if (originalDotenvProdKey === undefined)
			delete process.env.DOTENV_PRIVATE_KEY_PRODUCTION;
		else process.env.DOTENV_PRIVATE_KEY_PRODUCTION = originalDotenvProdKey;
	}
});
