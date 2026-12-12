interface ChevronIconProps {
	direction: "left" | "right";
	size?: number;
	strokeWidth?: number;
}

export default function ChevronIcon({
	direction,
	size = 24,
	strokeWidth = 2,
}: ChevronIconProps) {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height={size}
			viewBox="0 0 24 24"
			width={size}
			xmlns="http://www.w3.org/2000/svg"
		>
			<path
				d={direction === "left" ? "m15 18-6-6 6-6" : "m9 18 6-6-6-6"}
				stroke="currentColor"
				strokeLinecap="round"
				strokeLinejoin="round"
				strokeWidth={strokeWidth}
			/>
		</svg>
	);
}
