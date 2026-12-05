try {
	module.exports = require("@suzuuuuu09/portfolio-core/publication");
} catch (error) {
	const detail = error instanceof Error ? error.message : String(error);
	throw new Error(
		`Failed to load @suzuuuuu09/portfolio-core/publication (${detail}). Run "pnpm install" and "pnpm --filter @suzuuuuu09/portfolio-core run build" at the repository root first.`,
		{ cause: error },
	);
}
