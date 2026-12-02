import { execFileSync } from "node:child_process";

const buildEnvironment = { ...process.env };
delete buildEnvironment.PORTFOLIO_CONTENT_TOKEN;

const installEnvironment = { ...buildEnvironment };
for (const key of Object.keys(installEnvironment)) {
	if (key.startsWith("DOTENV_PRIVATE_KEY")) {
		delete installEnvironment[key];
	}
}

const fetchEnvironment = { ...installEnvironment };
if (process.env.PORTFOLIO_CONTENT_TOKEN !== undefined) {
	fetchEnvironment.PORTFOLIO_CONTENT_TOKEN =
		process.env.PORTFOLIO_CONTENT_TOKEN;
}

execFileSync("pnpm", ["install", "--frozen-lockfile"], {
	env: installEnvironment,
	stdio: "inherit",
});
execFileSync(process.execPath, ["scripts/fetch-private-content.mjs"], {
	env: fetchEnvironment,
	stdio: "inherit",
});
execFileSync("pnpm", ["run", "build"], {
	env: buildEnvironment,
	stdio: "inherit",
});
