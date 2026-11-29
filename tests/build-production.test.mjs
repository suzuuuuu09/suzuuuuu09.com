import assert from "node:assert/strict";
import childProcess from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";

test("production isolates content credentials to fetch and dotenv keys to build", async () => {
	const original = childProcess.execFileSync;
	const keys = [
		"PORTFOLIO_CONTENT_TOKEN",
		"DOTENV_PRIVATE_KEY",
		"DOTENV_PRIVATE_KEY_PRODUCTION",
		"DOTENV_PRIVATE_KEY_DEV",
		"DOTENV_PRIVATE_KEYCUSTOM",
	];
	const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
	const calls = [];
	process.env.PORTFOLIO_CONTENT_TOKEN = "SYNTHETIC_PRODUCTION_TOKEN";
	process.env.DOTENV_PRIVATE_KEY = "SYNTHETIC_DOTENV_KEY";
	process.env.DOTENV_PRIVATE_KEY_PRODUCTION = "SYNTHETIC_DOTENV_PROD_KEY";
	process.env.DOTENV_PRIVATE_KEY_DEV = "SYNTHETIC_DOTENV_DEV_KEY";
	process.env.DOTENV_PRIVATE_KEYCUSTOM = "SYNTHETIC_DOTENV_CUSTOM_KEY";
	try {
		childProcess.execFileSync = (command, args, options) => {
			calls.push([command, args]);
			const isFetch = command === process.execPath;
			const isBuild = command === "pnpm" && args[0] === "run";
			assert.equal(
				options.env.PORTFOLIO_CONTENT_TOKEN,
				isFetch ? "SYNTHETIC_PRODUCTION_TOKEN" : undefined,
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEY,
				isBuild ? "SYNTHETIC_DOTENV_KEY" : undefined,
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEY_PRODUCTION,
				isBuild ? "SYNTHETIC_DOTENV_PROD_KEY" : undefined,
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEY_DEV,
				isBuild ? "SYNTHETIC_DOTENV_DEV_KEY" : undefined,
			);
			assert.equal(
				options.env.DOTENV_PRIVATE_KEYCUSTOM,
				isBuild ? "SYNTHETIC_DOTENV_CUSTOM_KEY" : undefined,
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
		for (const key of keys) {
			if (saved[key] === undefined) delete process.env[key];
			else process.env[key] = saved[key];
		}
	}
});
