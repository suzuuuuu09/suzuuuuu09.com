import { useEffect, useState } from "react";
import { css } from "styled-system/css";
import { Card } from "@/components/ui/Card";
import { Grid } from "@/components/ui/Grid";
import type { Repositories, Repository } from "@/lib/repositories";

const focusRing = {
	outline: "2px solid",
	outlineColor: "sz.primary",
	outlineOffset: "3px",
	borderRadius: "sm",
} as const;

const linkClass = css({
	color: "sz.primary",
	textDecoration: "underline",
	textUnderlineOffset: "3px",
	overflowWrap: "anywhere",
	_focusVisible: focusRing,
});

const topicClass = css({
	px: "2",
	py: "1",
	borderRadius: "full",
	bg: "sz.primary/20",
	color: "sz.text.main",
	fontSize: "xs",
	lineHeight: "1.2",
	overflowWrap: "anywhere",
});

function RepositoryMeta({ repository }: { repository: Repository }) {
	const { primaryLanguage, stargazerCount, updatedAt } = repository;
	const updatedDate = updatedAt.slice(0, 10);

	return (
		<div
			className={css({
				display: "flex",
				alignItems: "center",
				flexWrap: "wrap",
				columnGap: "4",
				rowGap: "1",
				color: "sz.text.sub",
				fontSize: "xs",
			})}
		>
			{primaryLanguage && (
				<span
					className={css({
						display: "inline-flex",
						alignItems: "center",
						gap: "1.5",
					})}
				>
					<span
						aria-hidden="true"
						className={css({
							w: "3",
							h: "3",
							borderRadius: "full",
							bg: "sz.text.sub",
						})}
						style={{ backgroundColor: primaryLanguage.color ?? undefined }}
					/>
					{primaryLanguage.name}
				</span>
			)}
			<span>
				<span className={css({ srOnly: true })}>スター数</span>
				<span aria-hidden="true">★</span> {stargazerCount.toLocaleString()}
			</span>
			<span>
				更新日{" "}
				<time dateTime={updatedAt}>{updatedDate.replaceAll("-", ".")}</time>
			</span>
		</div>
	);
}

function RepositoryCard({ repository }: { repository: Repository }) {
	const { name, description, url, homepageUrl, topics } = repository;

	return (
		<Card maxW="full" className={css({ h: "full" })}>
			<div
				className={css({
					display: "flex",
					flexDir: "column",
					gap: "3",
					h: "full",
					p: "6",
					bg: "sz.primary/10",
				})}
			>
				<h3
					className={css({
						fontSize: "lg",
						fontWeight: "bold",
						lineHeight: "snug",
					})}
				>
					<a href={url} target="_blank" rel="noopener" className={linkClass}>
						{name}
					</a>
				</h3>

				{description && (
					<p className={css({ color: "sz.text.main", fontSize: "sm" })}>
						{description}
					</p>
				)}

				{topics.length > 0 && (
					<ul
						aria-label="トピック"
						className={css({ display: "flex", flexWrap: "wrap", gap: "1.5" })}
					>
						{topics.map((topic) => (
							<li key={topic} className={topicClass}>
								{topic}
							</li>
						))}
					</ul>
				)}

				<div
					className={css({
						display: "flex",
						flexDir: "column",
						gap: "2",
						mt: "auto",
						fontSize: "sm",
					})}
				>
					{homepageUrl && (
						<a
							href={homepageUrl}
							target="_blank"
							rel="noopener"
							aria-label={`${name}のサイトを開く`}
							className={linkClass}
						>
							サイトを開く
						</a>
					)}
					<RepositoryMeta repository={repository} />
				</div>
			</div>
		</Card>
	);
}

function RepositoryRow({ repository }: { repository: Repository }) {
	return (
		<li
			className={css({
				display: "flex",
				flexDir: "column",
				gap: "1.5",
				py: "4",
				borderTopWidth: "1px",
				borderColor: "sz.border",
			})}
		>
			<a
				href={repository.url}
				target="_blank"
				rel="noopener"
				className={`${linkClass} ${css({ alignSelf: "start", fontWeight: "bold" })}`}
			>
				{repository.name}
			</a>

			{repository.description && (
				<p className={css({ fontSize: "sm" })}>{repository.description}</p>
			)}

			<RepositoryMeta repository={repository} />
		</li>
	);
}

export default function RepositoryList() {
	const [data, setData] = useState<Repositories | null>(null);
	const [error, setError] = useState(false);
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		const controller = new AbortController();
		setError(false);

		fetch("/api/repos", { signal: controller.signal })
			.then(async (response) => {
				if (!response.ok) throw new Error("Repositories unavailable");
				const result: Repositories = await response.json();
				if (!controller.signal.aborted) setData(result);
			})
			.catch(() => {
				if (!controller.signal.aborted) setError(true);
			});

		return () => controller.abort();
	}, [attempt]);

	if (!data) {
		return (
			<div
				role="status"
				className={css({
					minH: "40",
					display: "flex",
					alignItems: "center",
					gap: "3",
					color: "sz.text.sub",
				})}
			>
				{error
					? "リポジトリを取得できませんでした。"
					: "リポジトリを読み込み中…"}
				{error && (
					<button
						type="button"
						onClick={() => setAttempt(attempt + 1)}
						className={css({
							color: "sz.primary",
							textDecoration: "underline",
							cursor: "pointer",
							_focusVisible: focusRing,
						})}
					>
						再試行
					</button>
				)}
			</div>
		);
	}

	const { pinned, repositories } = data;

	return (
		<div className={css({ color: "sz.text.main" })}>
			{pinned.length > 0 && (
				<Grid variant="article" className={css({ alignItems: "stretch!" })}>
					{pinned.map((repository) => (
						<RepositoryCard key={repository.url} repository={repository} />
					))}
				</Grid>
			)}

			{repositories.length > 0 && (
				<details open={pinned.length === 0} className={css({ mt: "8" })}>
					<summary
						className={css({
							w: "fit-content",
							mb: "4",
							cursor: "pointer",
							fontWeight: "bold",
							_hover: { color: "sz.primary" },
							_focusVisible: focusRing,
						})}
					>
						公開リポジトリの一覧（{repositories.length}件）
					</summary>
					<ul>
						{repositories.map((repository) => (
							<RepositoryRow key={repository.url} repository={repository} />
						))}
					</ul>
				</details>
			)}

			{pinned.length === 0 && repositories.length === 0 && (
				<p>公開リポジトリはありません。</p>
			)}
		</div>
	);
}
