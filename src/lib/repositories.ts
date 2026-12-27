import { z } from "astro/zod";

const repositorySchema = z.object({
	name: z.string().min(1),
	description: z.string().nullable(),
	url: z.url({ protocol: /^https$/, hostname: /^github\.com$/ }),
	homepageUrl: z
		.url({ protocol: /^https?$/ })
		.nullable()
		.catch(null),
	primaryLanguage: z
		.object({
			name: z.string(),
			color: z
				.string()
				.regex(/^#[\da-f]{6}$/i)
				.nullable()
				.catch(null),
		})
		.nullable(),
	stargazerCount: z.number().int().min(0),
	topics: z.array(z.string()),
	updatedAt: z.iso.datetime(),
});

export const repositoriesSchema = z.object({
	pinned: z.array(repositorySchema),
	repositories: z.array(repositorySchema),
});

export type Repository = z.infer<typeof repositorySchema>;

export type Repositories = z.infer<typeof repositoriesSchema>;
