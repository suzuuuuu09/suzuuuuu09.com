type TwitterTheme = "light" | "dark";

interface TwitterWidgetWindow extends Window {
	twttr?: {
		widgets?: {
			createTweet: (
				tweetId: string,
				container: HTMLElement,
				options?: {
					width?: number | string;
					theme?: TwitterTheme;
					dnt?: boolean;
					conversation?: "none" | "all";
					align?: "left" | "center" | "right";
				},
			) => Promise<unknown>;
		};
	};
}

const TWITTER_WIDGETS_SRC = "https://platform.twitter.com/widgets.js";

let widgetsPromise: Promise<void> | null = null;
let twitterRenderCounter = 0;

function getTheme(): TwitterTheme {
	return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function createStagingContainer(): HTMLDivElement {
	const staging = document.createElement("div");
	staging.dataset.twitterEmbedStaging = "true";
	Object.assign(staging.style, {
		position: "fixed",
		left: "-99999px",
		top: "0",
		visibility: "hidden",
		pointerEvents: "none",
		width: "550px",
		maxWidth: "550px",
	});
	document.body.append(staging);
	return staging;
}

function getTwitterWrapper(container: HTMLElement): HTMLElement | null {
	return container.closest<HTMLElement>(".twitter-embed-container");
}

async function ensureWidgets(): Promise<void> {
	const twitterWindow = window as TwitterWidgetWindow;

	if (twitterWindow.twttr?.widgets?.createTweet) return;

	if (widgetsPromise) {
		await widgetsPromise;
		return;
	}

	widgetsPromise = new Promise<void>((resolve, reject) => {
		const existing = document.querySelector<HTMLScriptElement>(
			"script[data-twitter-widgets='true']",
		);

		if (existing && twitterWindow.twttr?.widgets?.createTweet) {
			resolve();
			return;
		}

		const script = existing ?? document.createElement("script");
		script.addEventListener("load", () => resolve(), { once: true });
		script.addEventListener(
			"error",
			() => reject(new Error("failed to load widgets.js")),
			{ once: true },
		);

		if (!existing) {
			script.async = true;
			script.setAttribute("charset", "utf-8");
			script.src = TWITTER_WIDGETS_SRC;
			script.dataset.twitterWidgets = "true";
			document.head.append(script);
		}
	});

	try {
		await widgetsPromise;
	} catch (error) {
		widgetsPromise = null;
		throw error;
	}
}

async function renderTwitterEmbed(container: HTMLElement): Promise<void> {
	const tweetId = container.dataset.twitterTweetId;
	if (!tweetId) return;

	const theme = getTheme();
	if (
		container.dataset.twitterRenderedTheme === theme &&
		container.dataset.twitterRenderState !== "loading"
	) {
		return;
	}

	if (
		container.dataset.twitterRenderState === "loading" &&
		container.dataset.twitterRequestedTheme === theme
	) {
		return;
	}

	const hasRenderedEmbed = Boolean(container.dataset.twitterRenderedTheme);
	const preserveVisibleEmbed =
		hasRenderedEmbed && container.dataset.twitterRenderedTheme !== theme;
	const renderTarget = createStagingContainer();
	const renderToken = String(++twitterRenderCounter);
	const wrapper = getTwitterWrapper(container);

	container.dataset.twitterRequestedTheme = theme;
	container.dataset.twitterRenderToken = renderToken;
	container.dataset.twitterRenderState = "loading";

	if (!preserveVisibleEmbed && wrapper) {
		wrapper.hidden = true;
	}

	try {
		await ensureWidgets();

		const twitterWindow = window as TwitterWidgetWindow;
		const createTweet = twitterWindow.twttr?.widgets?.createTweet;
		if (!createTweet) {
			throw new Error("createTweet is unavailable");
		}

		await createTweet(tweetId, renderTarget, {
			width: 550,
			theme,
			dnt: true,
			conversation: "none",
			align: "center",
		});

		if (container.dataset.twitterRenderToken !== renderToken) {
			renderTarget.remove();
			return;
		}

		container.replaceChildren(...Array.from(renderTarget.childNodes));
		renderTarget.remove();

		container.dataset.twitterRenderedTheme = theme;
		container.dataset.twitterRenderState = "ready";
		if (wrapper) {
			wrapper.hidden = false;
		}
	} catch {
		if (container.dataset.twitterRenderToken !== renderToken) {
			renderTarget.remove();
			return;
		}

		renderTarget.remove();
		container.dataset.twitterRenderState = "ready";
		delete container.dataset.twitterRenderedTheme;
		if (wrapper && !preserveVisibleEmbed) {
			const twitterUrl = container.dataset.twitterUrl;
			let safeUrl: string | null = null;
			if (twitterUrl) {
				try {
					const parsed = new URL(twitterUrl);
					if (parsed.protocol === "https:" || parsed.protocol === "http:") {
						safeUrl = parsed.href;
					}
				} catch {
					safeUrl = null;
				}
			}

			if (safeUrl) {
				const link = document.createElement("a");
				link.href = safeUrl;
				link.target = "_blank";
				link.rel = "noopener noreferrer";
				link.textContent = "X (Twitter) でポストを見る";
				container.replaceChildren(link);
				wrapper.hidden = false;
			} else {
				wrapper.hidden = true;
			}
		}
	}
}

export async function refreshTwitterEmbeds(
	root: ParentNode = document,
): Promise<void> {
	const embeds = Array.from(
		root.querySelectorAll<HTMLElement>("[data-twitter-embed]"),
	);

	await Promise.all(embeds.map((embed) => renderTwitterEmbed(embed)));
}
