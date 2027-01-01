import { z } from "astro/zod";

const dateSchema = z
	.union([z.date(), z.string().trim().min(1)])
	.pipe(z.coerce.date());

const profileFrontmatterSchema = z.object({
	career: z.array(
		z.object({
			start: dateSchema,
			end: dateSchema.nullish(),
			title: z.string().trim().min(1),
			description: z.string().nullish(),
		}),
	),
});

export function parseCareer(frontmatter: unknown) {
	return profileFrontmatterSchema
		.parse(frontmatter)
		.career.map(({ start, end, title, description }) => ({
			dates: { start, end },
			title,
			description,
		}));
}
