import { defineCollection } from "astro:content";
import {
	blogCollectionSchema,
	productCollectionSchema,
} from "@suzuuuuu09/portfolio-core/schema";
import { glob } from "astro/loaders";
import { contentPatterns } from "./lib/published-content.mjs";

const blogCollection = defineCollection({
	loader: glob({
		base: "./src/content/blog",
		pattern: contentPatterns(
			"./src/content/blog",
			process.env.SITE_PRODUCTION_BUILD !== "1" &&
				process.env.NODE_ENV === "development",
			blogCollectionSchema,
		),
	}),
	schema: blogCollectionSchema,
});

const productCollection = defineCollection({
	loader: glob({
		base: "./src/content/product",
		pattern: contentPatterns(
			"./src/content/product",
			process.env.SITE_PRODUCTION_BUILD !== "1" &&
				process.env.NODE_ENV === "development",
			productCollectionSchema,
		),
	}),
	schema: productCollectionSchema,
});

// コレクションを保存
export const collections = {
	blog: blogCollection,
	product: productCollection,
};
