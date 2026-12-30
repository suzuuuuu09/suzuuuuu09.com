// @ts-check

import cloudflare from "@astrojs/cloudflare";
import { unified } from "@astrojs/markdown-remark";
import partytown from "@astrojs/partytown";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import remarkCallout from "@r4ai/remark-callout";
import {
	createUnifiedExternalLinks,
	createUnifiedWikiLinks,
	headingLinks,
	remarkObsidian,
	unifiedCaption,
	unifiedKatex,
} from "@suzuuuuu09/portfolio-core/markdown";
import { createNodeUnifiedEmbedLinks } from "@suzuuuuu09/portfolio-core/node";
import { defineConfig, envField, fontProviders } from "astro/config";
import expressiveCode from "astro-expressive-code";
import rehypeMermaid from "rehype-mermaid";
import remarkFileTree from "remark-file-tree";
import remarkMath from "remark-math";
import { agentMarkdownIntegration } from "./scripts/generate-markdown.mjs";
import { R2_URL } from "./src/consts/base";

export const embedLinksPlugin = createNodeUnifiedEmbedLinks();

if (
	(process.argv.includes("build") ||
		process.env.SITE_PRODUCTION_BUILD === "1") &&
	process.env.PREVIEW_DRAFTS === "true"
) {
	throw new Error("PREVIEW_DRAFTS=true is forbidden in production builds");
}

// https://astro.build/config
export default defineConfig({
	site: "https://suzuuuuu09.com",
	cacheDir: process.env.SITE_BUILD_CACHE ?? "./node_modules/.astro",
	output: "static",
	// No Astro.session usage; stops the Cloudflare adapter auto-wiring the SESSION KV driver.
	session: false,
	// Web subsets only cover glyphs used in published content; the rest falls back to system fonts.
	// OG image generation keeps using the full TTFs in public/fonts.
	fonts: [
		{
			provider: fontProviders.local(),
			name: "IBM Plex Sans JP Web",
			cssVariable: "--ibm-plex-sans-jp",
			fallbacks: [
				"-apple-system",
				"system-ui",
				"sans-serif",
				"Apple Color Emoji",
				"Segoe UI Emoji",
				"Segoe UI Symbol",
				"Noto Color Emoji",
			],
			optimizedFallbacks: false,
			display: "swap",
			options: {
				variants: [
					{
						src: ["./src/assets/fonts/IBMPlexSansJP-Regular-web.woff2"],
						weight: 400,
						style: "normal",
					},
					{
						src: ["./src/assets/fonts/IBMPlexSansJP-Bold-web.woff2"],
						weight: 700,
						style: "normal",
					},
				],
			},
		},
		{
			provider: fontProviders.local(),
			name: "Moralerspace Neon Web",
			cssVariable: "--moralerspace-neon",
			fallbacks: ["ui-monospace", "SFMono-Regular", "Consolas", "monospace"],
			optimizedFallbacks: false,
			display: "swap",
			options: {
				variants: [
					{
						src: ["./src/assets/fonts/MoralerspaceNeon-Regular-web.woff2"],
						weight: 400,
						style: "normal",
					},
				],
			},
		},
	],
	env: {
		schema: {
			PREVIEW_DRAFTS: envField.boolean({
				context: "server",
				access: "public",
				default: false,
			}),
		},
	},
	// Static pages use Node-only rendering dependencies during development.
	adapter:
		process.argv[2] === "dev"
			? undefined
			: cloudflare({
					prerenderEnvironment: "node",
				}),

	integrations: [
		sitemap({
			filter: (page) =>
				!/\/blog\/(?:category\/[^/]+\/)?1\/$/.test(new URL(page).pathname),
			i18n: {
				defaultLocale: "ja",
				locales: {
					ja: "ja-JP",
				},
			},
		}),
		react(),
		expressiveCode({
			emitExternalStylesheet: false,
			themes: ["catppuccin-latte", "catppuccin-mocha"],
			customizeTheme: (theme) => {
				// テーマのtypeに応じてnameを設定
				theme.name = theme.type;
			},
			styleOverrides: {
				codeFontFamily: "var(--moralerspace-neon)",
				uiFontFamily: "var(--ibm-plex-sans-jp)",
				codeFontSize: "0.95rem",
				uiFontSize: "1rem",
			},
			defaultProps: {
				wrap: false,
			},
		}),
		partytown({
			config: {
				forward: ["dataLayer.push"],
			},
		}),
		agentMarkdownIntegration(),
	],

	image: {
		remotePatterns: [
			{
				protocol: "https",
				hostname: "content.suzuuuuu09.com",
				port: "",
				pathname: "/**",
			},
		],
		domains: ["content.suzuuuuu09.com"],
	},

	markdown: {
		processor: unified({
			remarkPlugins: [
				// remarkFileTree,
				remarkObsidian,
				remarkMath,
				unifiedKatex,
				createUnifiedWikiLinks({ baseUrl: R2_URL }),
				remarkCallout,
				embedLinksPlugin,
				[
					remarkFileTree,
					{
						iconThemeMode: "dark",
					},
				],
			],
			rehypePlugins: [
				unifiedCaption,
				[
					rehypeMermaid,
					{
						strategy: "img-svg",
						dark: true,
						colorScheme: "light",
						prefix: "site-mermaid",
					},
				],
				headingLinks,
				createUnifiedExternalLinks({
					target: "_blank",
					rel: ["nofollow", "noopener", "noreferrer"],
					properties: (node) => {
						const classNames = Array.isArray(node.properties.className)
							? node.properties.className
							: node.properties.className
								? [node.properties.className]
								: [];

						return { className: [...classNames, "external-link"] };
					},
				}),
			],
			remarkRehype: {
				footnoteLabelTagName: "h2",
				footnoteLabel: "脚注",
			},
		}),
	},
	vite: {
		ssr: {
			external: ["@resvg/resvg-js", "css-tree", "csso"],
		},
		optimizeDeps: {
			exclude: ["@resvg/resvg-js"],
		},
	},
});
