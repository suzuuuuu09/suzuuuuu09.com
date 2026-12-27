import type { APIRoute } from "astro";
import { repositoriesSchema } from "@/lib/repositories";

export const prerender = false;

export const GET: APIRoute = async () => {
	try {
		const response = await fetch("https://api.suzuuuuu09.com/github/repos", {
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok) throw new Error("Repository API unavailable");
		return Response.json(repositoriesSchema.parse(await response.json()), {
			headers: { "Cache-Control": "public, max-age=3600" },
		});
	} catch {
		return Response.json(
			{ error: "リポジトリを取得できませんでした。" },
			{
				status: 502,
				headers: { "Cache-Control": "no-store" },
			},
		);
	}
};
