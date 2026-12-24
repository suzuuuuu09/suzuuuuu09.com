import { carouselAnatomy } from "@ark-ui/react/carousel";
import { sva } from "styled-system/css";

const triggerStyles = {
	display: "flex",
	alignItems: "center",
	justifyContent: "center",
	w: "11",
	h: "11",
	minW: "11",
	minH: "11",
	p: "0",
	borderRadius: "full",
	borderWidth: "1px",
	borderColor: "sz.border",
	bg: "sz.bg/90",
	color: "sz.text.main",
	boxShadow: "md",
	cursor: "pointer",
	touchAction: "manipulation",
	opacity: 0,
	pointerEvents: "auto",
	transition: "opacity 150ms ease, border-color 150ms ease",
	_hover: {
		opacity: 1,
		borderColor: "sz.primary",
	},
	_focusVisible: {
		opacity: 1,
		outline: "2px solid",
		outlineColor: "sz.primary",
		outlineOffset: "2px",
	},
	_active: {
		transform: "translateY(1px)",
	},
	"@media (prefers-reduced-motion: reduce)": {
		transition: "none",
	},
};

export const carouselStyles = sva({
	slots: carouselAnatomy.keys(),
	base: {
		root: {
			position: "relative",
			w: "full",
			aspectRatio: { base: "16 / 10", md: "16 / 9" },
			maxH: { base: "280px", md: "440px", lg: "500px" },
			overflow: "hidden",
			borderRadius: "xl",
			"&:hover [data-part='prev-trigger']": {
				opacity: 1,
			},
			"&:hover [data-part='next-trigger']": {
				opacity: 1,
			},
			"&:focus-within [data-part='prev-trigger']": {
				opacity: 1,
			},
			"&:focus-within [data-part='next-trigger']": {
				opacity: 1,
			},
			"@media (hover: none)": {
				"& [data-part='prev-trigger']": {
					opacity: 1,
				},
				"& [data-part='next-trigger']": {
					opacity: 1,
				},
			},
		},
		itemGroup: {
			h: "full",
			"&::-webkit-scrollbar": {
				display: "none",
			},
		},
		item: {
			display: "flex",
			alignItems: "center",
			justifyContent: "center",
			h: "full",
			w: "full",
		},
		control: {
			position: "absolute",
			top: "50%",
			right: "0",
			left: "0",
			zIndex: 1,
			display: "flex",
			alignItems: "center",
			justifyContent: "space-between",
			px: { base: "2", md: "4" },
			pointerEvents: "none",
			transform: "translateY(-50%)",
		},
		prevTrigger: triggerStyles,
		nextTrigger: triggerStyles,
		indicatorGroup: {
			position: "absolute",
			bottom: "3",
			left: "50%",
			right: "auto",
			transform: "translateX(-50%)",
			zIndex: 1,
			display: "flex",
			justifyContent: "center",
			gap: "1",
			px: "2",
			py: "0.5",
			borderRadius: "full",
			bg: "black/45",
			backdropFilter: "blur(6px)",
			pointerEvents: "none",
		},
		indicator: {
			display: "grid",
			placeItems: "center",
			w: "8",
			h: "8",
			p: "0",
			border: "none",
			borderRadius: "full",
			bg: "transparent",
			cursor: "pointer",
			pointerEvents: "auto",
			_before: {
				content: '""',
				w: "2.5",
				h: "2.5",
				borderRadius: "full",
				bg: "white",
				boxShadow: "sm",
				opacity: 0.45,
				transition: "opacity 0.2s ease, transform 0.2s ease",
			},
			"&[data-current]::before": {
				opacity: 1,
				transform: "scale(1.2)",
			},
			"&:hover::before": {
				opacity: 1,
			},
			_focusVisible: {
				outline: "2px solid",
				outlineColor: "sz.primary",
				outlineOffset: "2px",
			},
		},
	},
});
