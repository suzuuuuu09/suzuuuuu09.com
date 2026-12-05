# `@suzuuuuu09/portfolio-core`

Shared schemas, publication rules, asset URL resolution, Markdown processors, browser-safe preview rendering, and article CSS for `suzuuuuu09.com`.

## Subpath Exports

| Subpath | Purpose | Runtime |
| --- | --- | --- |
| `@suzuuuuu09/portfolio-core/schema` | Pure Zod Frontmatter schemas (Draft, Publication, Astro collection, Fixed Page) | Universal |
| `@suzuuuuu09/portfolio-core/assets` | Asset reference normalization and injectable URL resolution | Universal |
| `@suzuuuuu09/portfolio-core/publication` | Frontmatter rules, duplicate slug check, content/media reference inspection, JST transition helpers | Universal (ESM & CJS) |
| `@suzuuuuu09/portfolio-core/markdown` | Shared remark/rehype plugins without Node built-ins or `process.env` | Universal |
| `@suzuuuuu09/portfolio-core/browser` | Safe pre-publication HTML preview (`renderPreviewHtml` with HTML5 allowlist sanitization; requires explicit `resolveAssetUrl` or `assetBaseUrl`) | Browser / Workers |
| `@suzuuuuu09/portfolio-core/styles` | Standalone article, embed, and callout CSS (`[data-theme="dark"]` & `.dark`, scoped under `.markdown-content`) | CSS |
| `@suzuuuuu09/portfolio-core/node` | Node OGP fetcher & oEmbed sanitizer (`open-graph-scraper`, `undici`, `@mixmark-io/domino` optional peers) | Node.js |

## License

Apache-2.0 — see [LICENSE](./LICENSE).
