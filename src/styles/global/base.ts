import { defineGlobalStyles } from "@pandacss/dev";

export const baseStyles = defineGlobalStyles({
	html: {
		colorScheme: "light",
		scrollBehavior: "smooth",
		"@media (prefers-reduced-motion: reduce)": {
			scrollBehavior: "auto",
		},
	},
	"html[data-theme='dark']": {
		colorScheme: "dark",
	},
	body: {
		color: "sz.text.main !important",
		bg: "sz.bg !important",
		fontFamily: "var(--ibm-plex-sans-jp) !important",
		fontFeatureSettings: "'palt'",
	},
	// スクロールバーのスタイル
	"::-webkit-scrollbar": {
		width: "10px",
		height: "10px",
	},
	"::-webkit-scrollbar-thumb": {
		bg: "sz.primary/30",
		"&:hover": {
			bg: "sz.primary/50",
		},
	},
});
