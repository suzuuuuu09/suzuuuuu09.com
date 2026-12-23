import type { ReactNode } from "react";
import { css, cx, sva } from "styled-system/css";

interface PanelProps {
	title: string;
	children?: ReactNode;
	visible?: "lg" | "base" | "always";
	collapsibleOnMobile?: boolean;
}

const panelStyles = sva({
	slots: ["root", "title"],
	base: {
		root: {
			w: "full",
			bg: "sz.bg-on.500",
			borderRadius: "xl",
			shadow: "sm",
			borderWidth: "1px",
			borderColor: "sz.border/20",
		},
		title: {
			fontSize: "lg",
			fontWeight: "bold",
		},
	},
	variants: {
		visible: {
			lg: {
				root: {
					display: { base: "none", lg: "block" },
				},
			},
			base: {
				root: {
					display: { base: "block", lg: "none" },
				},
			},
			always: {
				root: {
					display: "block",
				},
			},
		},
		collapsible: {
			false: {
				root: {
					px: "4",
					py: "6",
				},
				title: {
					color: "sz.text.main",
					mb: "4",
					px: "2",
				},
			},
			true: {
				root: {
					px: { base: "2", lg: "4" },
					py: { base: "2", lg: "6" },
				},
				title: {
					color: "inherit",
					mb: "0",
					px: "0",
				},
			},
		},
	},
});

const collapsibleRootClass = css({
	"&[open] [data-panel-plus-bar]": {
		opacity: 0,
		transform: "scaleY(0)",
	},
});

const collapsibleTitleClass = css({
	display: "flex",
	alignItems: "center",
	justifyContent: "space-between",
	gap: "3",
	w: "full",
	minH: { base: "11", lg: "auto" },
	px: { base: "3", lg: "2" },
	py: { base: "2", lg: "0" },
	mb: { base: "0", lg: "4" },
	borderRadius: { base: "lg", lg: "0" },
	color: "sz.text.main",
	cursor: { base: "pointer", lg: "default" },
	pointerEvents: { base: "auto", lg: "none" },
	listStyleType: "none",
	touchAction: "manipulation",
	transition:
		"background-color var(--durations-fast) var(--easings-out), color var(--durations-fast) var(--easings-out)",
	_hover: {
		bg: { base: "sz.primary/10", lg: "transparent" },
		color: { base: "sz.primary", lg: "sz.text.main" },
	},
	_active: {
		bg: { base: "sz.primary/15", lg: "transparent" },
	},
	_focusVisible: {
		outline: "2px solid",
		outlineColor: "sz.primary",
		outlineOffset: "2px",
	},
	"&:hover [data-panel-toggle]": {
		borderColor: "sz.primary/50",
		color: "sz.primary",
	},
	"@media (prefers-reduced-motion: reduce)": {
		transition: "none",
	},
	"&::marker": {
		display: "none",
	},
	"&::-webkit-details-marker": {
		display: "none",
	},
});

const toggleIconClass = css({
	display: { base: "inline-grid", lg: "none" },
	placeItems: "center",
	w: "7",
	h: "7",
	borderRadius: "md",
	bg: "sz.bg",
	borderWidth: "1px",
	borderStyle: "solid",
	borderColor: "sz.border/70",
	color: "sz.text.sub",
	flexShrink: "0",
	transition:
		"border-color var(--durations-fast) var(--easings-out), color var(--durations-fast) var(--easings-out)",
	"@media (prefers-reduced-motion: reduce)": {
		transition: "none",
	},
});

const plusBarClass = css({
	transformBox: "fill-box",
	transformOrigin: "center",
	transition:
		"transform var(--durations-fast) var(--easings-out), opacity var(--durations-fast) var(--easings-out)",
	"@media (prefers-reduced-motion: reduce)": {
		transition: "none",
	},
});

const collapsibleContentClass = css({
	mt: { base: "2", lg: "0" },
	pt: { base: "2", lg: "0" },
	px: { base: "1", lg: "0" },
	borderTopWidth: { base: "1px", lg: "0" },
	borderTopColor: "sz.border/30",
});

export default function Panel(props: PanelProps) {
	const { title, children, visible = "always" } = props;
	const { collapsibleOnMobile = false } = props;
	const styles = panelStyles({ visible, collapsible: collapsibleOnMobile });

	if (collapsibleOnMobile) {
		return (
			<details
				className={cx(styles.root, collapsibleRootClass)}
				data-collapsible-panel
			>
				<summary className={collapsibleTitleClass}>
					<span className={styles.title} role="heading" aria-level={2}>
						{title}
					</span>
					<span
						aria-hidden="true"
						className={toggleIconClass}
						data-panel-toggle
					>
						<svg
							aria-hidden="true"
							fill="none"
							height="16"
							stroke="currentColor"
							strokeLinecap="round"
							strokeWidth="2.2"
							viewBox="0 0 24 24"
							width="16"
						>
							<path d="M5 12h14" />
							<path className={plusBarClass} d="M12 5v14" data-panel-plus-bar />
						</svg>
					</span>
				</summary>
				<div className={collapsibleContentClass}>{children}</div>
			</details>
		);
	}

	return (
		<section className={styles.root}>
			<h2 className={styles.title}>{title}</h2>
			{children}
		</section>
	);
}
