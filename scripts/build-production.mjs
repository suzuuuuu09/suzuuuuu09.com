import { execFileSync } from "node:child_process";

const buildEnvironment = { ...process.env };
delete buildEnvironment.PORTFOLIO_CONTENT_TOKEN;

const installEnvironment = { ...buildEnvironment };
for (const key of Object.keys(installEnvironment)) {
	if (key === "DOTENV_PRIVATE_KEY" || key.startsWith("DOTENV_PRIVATE_KEY_")) {
		delete installEnvironment[key];
	}
}

execFileSync("pnpm", ["install", "--frozen-lockfile"], {
	env: installEnvironment,
	stdio: "inherit",
});
execFileSync(process.execPath, ["scripts/fetch-private-content.mjs"], {
	env: process.env,
	stdio: "inherit",
});
execFileSync("pnpm", ["run", "build"], {
	env: buildEnvironment,
	stdio: "inherit",
});
