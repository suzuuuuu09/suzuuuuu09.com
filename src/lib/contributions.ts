import { z } from "astro/zod";

export interface ContributionDay {
	date: string;
	count: number;
	level: number;
}

export interface Contributions {
	username: string;
	total: number;
	weeks: (ContributionDay | null)[][];
}

const contributionDaySchema = z.object({
	date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	count: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
	level: z.number().int().min(0).max(4),
});

const rawContributionsSchema = z.object({
	username: z.string().regex(/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i),
	total: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
	weeks: z
		.array(
			z.object({
				days: z.array(contributionDaySchema).min(1).max(7),
			}),
		)
		.min(1)
		.max(54),
});

export function formatContribution(day: ContributionDay): string {
	const date = new Date(`${day.date}T00:00:00Z`)
		.toLocaleDateString("en-US", {
			weekday: "short",
			month: "short",
			day: "numeric",
			year: "numeric",
			timeZone: "UTC",
		})
		.replaceAll(",", "");
	return `${day.count === 0 ? "No" : day.count} Contribution${day.count === 1 ? "" : "s"} on ${date}.`;
}

export function parseContributions(value: unknown): Contributions {
	const invalid = () => new TypeError("Invalid contribution data");
	const parsed = rawContributionsSchema.safeParse(value);
	if (!parsed.success) throw invalid();

	const data = parsed.data;
	let previousDate = "";
	const weeks = data.weeks.map((week) => {
		const cells: (ContributionDay | null)[] = Array(7).fill(null);
		let weekStart: number | undefined;
		for (const day of week.days) {
			const date = new Date(`${day.date}T00:00:00Z`);
			if (
				!Number.isFinite(date.getTime()) ||
				date.toISOString().slice(0, 10) !== day.date ||
				day.date <= previousDate
			)
				throw invalid();
			const weekday = date.getUTCDay();
			const start = date.getTime() - weekday * 86_400_000;
			if (weekStart !== undefined && weekStart !== start) throw invalid();
			weekStart = start;
			previousDate = day.date;
			cells[weekday] = day;
		}
		return cells;
	});
	return { username: data.username, total: data.total, weeks };
}
