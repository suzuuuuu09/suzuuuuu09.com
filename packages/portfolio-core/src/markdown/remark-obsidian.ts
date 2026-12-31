import type { PhrasingContent, Root } from "mdast";
import type {
	CompileContext,
	Extension as FromMarkdownExtension,
} from "mdast-util-from-markdown";
import { fromMarkdown } from "mdast-util-from-markdown";
import { splice } from "micromark-util-chunked";
import { classifyCharacter } from "micromark-util-classify-character";
import { resolveAll } from "micromark-util-resolve-all";
import type {
	Event,
	Extension as MicromarkExtension,
	Token,
	TokenizeContext,
	Tokenizer,
} from "micromark-util-types";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import type {} from "remark-parse";
import { type Plugin, unified } from "unified";
import { visit } from "unist-util-visit";

declare module "micromark-util-types" {
	interface TokenTypeMap {
		obsidianCommentMarker: "obsidianCommentMarker";
		obsidianEmptyComment: "obsidianEmptyComment";
		obsidianEscapedMarker: "obsidianEscapedMarker";
		obsidianMark: "obsidianMark";
		obsidianMarkSequence: "obsidianMarkSequence";
		obsidianMarkSequenceTemporary: "obsidianMarkSequenceTemporary";
		obsidianMarkText: "obsidianMarkText";
		obsidianUrlStart: "obsidianUrlStart";
	}

	interface Token {
		_open?: boolean;
		_close?: boolean;
	}
}

const EQUALS = 61;

function markSyntax(): MicromarkExtension {
	const mark = {
		name: "obsidian-mark",
		tokenize: tokenizeMark,
		resolveAll: resolveMarks,
	};

	return {
		text: { [EQUALS]: mark },
		insideSpan: { null: [mark] },
	};
}

const tokenizeMark: Tokenizer = function (effects, ok, nok) {
	const previous = this.previous;
	let size = 0;

	return start;

	function start(code: number | null) {
		if (code !== EQUALS || previous === EQUALS) {
			return nok(code);
		}

		effects.enter("obsidianMarkSequenceTemporary");
		return more(code);
	}

	function more(code: number | null) {
		if (code === EQUALS) {
			if (size > 1) return nok(code);
			effects.consume(code);
			size++;
			return more;
		}
		if (size < 2) return nok(code);

		const token = effects.exit("obsidianMarkSequenceTemporary");
		const before = classifyCharacter(previous);
		const after = classifyCharacter(code);

		token._open = after !== 1;
		token._close = before !== 1;

		return ok(code);
	}
};

function resolveMarks(events: Event[], context: TokenizeContext): Event[] {
	const openers: Token[] = [];
	const pairs: Array<{ opener: Token; closer: Token }> = [];
	const closedTokens = new Set<Token>();

	for (const [kind, token] of events) {
		if (token.type !== "obsidianMarkSequenceTemporary") continue;

		if (kind === "enter" && token._close) {
			const opener = openers.at(-1);
			if (opener && opener.start.line === token.start.line) {
				pairs.push({ opener, closer: token });
				openers.pop();
				closedTokens.add(token);
			}
		}

		if (kind === "exit" && token._open && !closedTokens.has(token)) {
			openers.push(token);
		}
	}

	for (const pair of pairs.sort((a, b) => {
		const aLength = a.closer.end.offset - a.opener.start.offset;
		const bLength = b.closer.end.offset - b.opener.start.offset;
		return aLength - bLength;
	})) {
		const openerExit = events.findIndex(
			([kind, token]) => kind === "exit" && token === pair.opener,
		);
		const closerEnter = events.findIndex(
			([kind, token]) => kind === "enter" && token === pair.closer,
		);
		if (openerExit < 1 || closerEnter <= openerExit) continue;

		pair.opener.type = "obsidianMarkSequence";
		pair.closer.type = "obsidianMarkSequence";
		const container: Token = {
			type: "obsidianMark",
			start: { ...pair.opener.start },
			end: { ...pair.closer.end },
		};
		const text: Token = {
			type: "obsidianMarkText",
			start: { ...pair.opener.end },
			end: { ...pair.closer.start },
		};
		const content = events.slice(openerExit + 1, closerEnter);
		const insideSpan = context.parser.constructs.insideSpan.null;
		const nextEvents: Event[] = [
			["enter", container, context],
			["enter", pair.opener, context],
			["exit", pair.opener, context],
			["enter", text, context],
		];

		if (insideSpan) {
			splice(
				nextEvents,
				nextEvents.length,
				0,
				resolveAll(insideSpan, content, context),
			);
		} else {
			splice(nextEvents, nextEvents.length, 0, content);
		}

		splice(nextEvents, nextEvents.length, 0, [
			["exit", text, context],
			["enter", pair.closer, context],
			["exit", pair.closer, context],
			["exit", container, context],
		]);
		splice(events, openerExit - 1, closerEnter - openerExit + 3, nextEvents);
	}

	for (const [, token] of events) {
		if (token.type === "obsidianMarkSequenceTemporary") token.type = "data";
	}

	return events;
}

function markFromMarkdown(): FromMarkdownExtension {
	return {
		enter: { obsidianMark: enterMark },
		exit: { obsidianMark: exitMark },
	};
}

function enterMark(this: CompileContext, token: Token) {
	this.enter(
		{
			type: "obsidianMark",
			children: [],
			data: { hName: "mark" },
		} as unknown as PhrasingContent,
		token,
	);
}

function exitMark(this: CompileContext, token: Token) {
	this.exit(token);
}

function fixedTextSyntax(
	type:
		| "obsidianCommentMarker"
		| "obsidianEmptyComment"
		| "obsidianEscapedMarker"
		| "obsidianUrlStart",
	text: string,
): MicromarkExtension {
	const tokenize: Tokenizer = (effects, ok, nok) => {
		let consumed = 0;

		return start;

		function start(code: number | null) {
			effects.enter(type);
			return more(code);
		}

		function more(code: number | null) {
			if (consumed === text.length) {
				effects.exit(type);
				return ok(code);
			}
			if (code !== text.charCodeAt(consumed)) return nok(code);

			effects.consume(code);
			consumed++;
			return more;
		}
	};

	return { text: { [text.charCodeAt(0)]: { name: type, tokenize } } };
}

type Neighbor = "text" | "space" | "lineBreak";

interface CommentMarker {
	kind: "text" | "htmlOrMath" | "escapedPercent" | "bareUrl" | "indentedCode";
	start: number;
	end: number;
	paragraph: number;
	before: Neighbor;
	after: Neighbor;
}

const BARE_URL = /^(?:https?:\/\/|www\.)[!-(*-;=-[\]-~]*/i;
const ENDS_WITH_BARE_URL = /(?<!\]\(|[<[`])(?:https?:\/\/|www\.)[^\s<]*$/i;
const BLANK_LINE = /\n[\s>]*\n/;
const BLANK_LINE_START = /^[\s>]*$/;
const BLANK_LINE_END = /^[ \t]*(?:\r?\n|$)/;
const CODE_FENCE = /^(?:`{3}|~{3})/;
const HTML_CODE_OR_TAG_OR_PERCENT =
	/<(pre|code|script|style)\b[\s\S]*?<\/\1>|<\/?[a-z](?:"[^"]*"|'[^']*'|[^"'>])*>|\\?%%/gi;
// LaTeX では `%` 以降が行末まで注釈になるので、別の行の `%%` と組にすると数式の行が消える。
const MATH_COMMENT = /(?<!\\)%%.*?%%/g;

// 文中の `$` は通貨記号でも使うので、コメントを探すときは `$$` だけを数式とみなす。
const { micromarkExtensions = [], fromMarkdownExtensions = [] } = unified()
	.use(remarkGfm)
	.use(remarkMath, { singleDollarTextMath: false })
	.freeze()
	.data();

const textOrSpace = (character: string): Neighbor =>
	/\s/.test(character) ? "space" : "text";

function findCommentMarkers(markdown: string): CommentMarker[] {
	const found: Array<Pick<CommentMarker, "kind" | "start" | "end">> = [];

	const addPercent = (kind: CommentMarker["kind"], offset: number) => {
		const isLastOfThree = /^%%%(?!%)/.test(markdown.slice(offset, offset + 4));
		const start = isLastOfThree ? offset + 1 : offset;
		found.push({ kind, start, end: start + 2 });
	};
	const addEscapedPercent = (start: number) =>
		found.push({ kind: "escapedPercent", start, end: start + 3 });

	const tree = fromMarkdown(markdown, {
		extensions: [
			...micromarkExtensions,
			fixedTextSyntax("obsidianCommentMarker", "%%"),
			fixedTextSyntax("obsidianEscapedMarker", "\\%%"),
			// GFM の裸の URL は空白まで続き、`https://example.com。%%文%%` のコメントやコードまで取り込む。
			// 日本語の文では URL の後ろに空白を置かないので、先に読み取り、範囲は BARE_URL で決める。
			fixedTextSyntax("obsidianUrlStart", "http"),
			fixedTextSyntax("obsidianUrlStart", "www."),
		],
		mdastExtensions: [
			...fromMarkdownExtensions,
			{
				enter: {
					obsidianCommentMarker(token) {
						addPercent("text", token.start.offset);
					},
					obsidianEscapedMarker(token) {
						addEscapedPercent(token.start.offset);
					},
					obsidianUrlStart(token) {
						const start = token.start.offset;
						const [url] = markdown.slice(start).match(BARE_URL) ?? [];
						if (url?.includes("%%")) {
							found.push({ kind: "bareUrl", start, end: start + url.length });
						}
					},
				},
			},
		],
	});

	visit(tree, (node) => {
		const start = node.position?.start.offset;
		const end = node.position?.end.offset;
		if (start === undefined || end === undefined) return;
		const source = markdown.slice(start, end);

		if (node.type === "html") {
			for (const { 0: text, index } of source.matchAll(
				HTML_CODE_OR_TAG_OR_PERCENT,
			)) {
				if (text === "%%") addPercent("htmlOrMath", start + index);
				if (text === "\\%%") addEscapedPercent(start + index);
			}
		}

		if (node.type === "math" || node.type === "inlineMath") {
			for (const { 0: text, index } of source.matchAll(MATH_COMMENT)) {
				addPercent("htmlOrMath", start + index);
				addPercent("htmlOrMath", start + index + text.length - 2);
			}
		}

		if (node.type === "code" && !CODE_FENCE.test(source)) {
			found.push({ kind: "indentedCode", start, end });
			for (const { index } of source.matchAll(/%%/g)) {
				addPercent("text", start + index);
			}
		}
	});

	let previousStart = 0;
	let paragraph = 0;

	return found
		.sort((a, b) => a.start - b.start)
		.map((marker) => {
			const skipped = markdown.slice(previousStart, marker.start);
			if (BLANK_LINE.test(skipped)) paragraph++;
			previousStart = marker.start;

			const lineStart = markdown.lastIndexOf("\n", marker.start - 1) + 1;
			const startsLine = BLANK_LINE_START.test(
				markdown.slice(lineStart, marker.start),
			);
			const endsLine = BLANK_LINE_END.test(markdown.slice(marker.end));

			return {
				...marker,
				paragraph,
				before: startsLine
					? "lineBreak"
					: textOrSpace(markdown.charAt(marker.start - 1)),
				after: endsLine
					? "lineBreak"
					: textOrSpace(markdown.charAt(marker.end)),
			};
		});
}

// 100万は相手のない `%%` 1つ分。それより小さい費用は、数が同じ読み方の順位を決めるためだけに使う。
const PAIRING_COST = {
	unpairedPercentHidden: 1_000_040,
	unpairedPercentShown: 1_000_000,
	unlikelyPair: 1_000_000,
	commentStartsInsideUrlOrCode: 1_995_000,
	acrossParagraphs: 10_000,
	enclosesOtherMarker: 100_000,
	looseSpacing: 50,
};

const isPercent = (marker: CommentMarker) =>
	marker.kind === "text" || marker.kind === "htmlOrMath";

const isAloneOnLine = (marker: CommentMarker) =>
	marker.before === "lineBreak" && marker.after === "lineBreak";

const isBlockComment = (opener: CommentMarker, closer: CommentMarker) =>
	isAloneOnLine(opener) && isAloneOnLine(closer);

const looksLikeCloser = (marker: CommentMarker) =>
	(marker.before === "text" && marker.after === "space") ||
	(marker.before !== "lineBreak" && marker.after === "lineBreak");

function spacingCost(opener: CommentMarker, closer: CommentMarker): number {
	if (isBlockComment(opener, closer)) return 0;

	const hasMatchingSpacing = opener.after === closer.before;
	if (looksLikeCloser(opener) && !hasMatchingSpacing) {
		return PAIRING_COST.unlikelyPair;
	}

	const isTight =
		hasMatchingSpacing && opener.after === "text" && opener.end < closer.start;
	return isTight ? 0 : PAIRING_COST.looseSpacing;
}

interface Reading {
	cost: number;
	next: number;
	pair?: [opener: CommentMarker, closer: CommentMarker];
}

function readingsOfPercent(markers: CommentMarker[], index: number): Reading[] {
	const opener = markers[index]!;
	const readings: Reading[] = [];
	let enclosedOtherMarkers = 0;
	let enclosedPercents = 0;

	for (let next = index + 1; next < markers.length; next++) {
		const closer = markers[next]!;
		if (!isPercent(closer)) {
			enclosedOtherMarkers++;
			continue;
		}

		let cost = PAIRING_COST.enclosesOtherMarker * enclosedOtherMarkers;
		if (opener.paragraph !== closer.paragraph) {
			cost += PAIRING_COST.acrossParagraphs;
		}
		if (enclosedPercents % 2 === 1) {
			cost += PAIRING_COST.unpairedPercentHidden - enclosedPercents;
		} else {
			cost += spacingCost(opener, closer);
			cost += (PAIRING_COST.unlikelyPair * enclosedPercents) / 2;
		}
		readings.push({ cost, next: next + 1, pair: [opener, closer] });

		enclosedPercents++;
	}

	readings.push({ cost: PAIRING_COST.unpairedPercentShown, next: index + 1 });
	return readings;
}

function readingsOfEscapedPercent(
	markers: CommentMarker[],
	index: number,
): Reading[] {
	const escaped = markers[index]!;
	const readings: Reading[] = [{ cost: 0, next: index + 1 }];

	const closer = markers[index + 1];
	if (closer && isPercent(closer) && closer.start > escaped.end) {
		const cost =
			escaped.after === closer.before ? 0 : PAIRING_COST.unlikelyPair;
		readings.push({ cost, next: index + 2 });
	}

	return readings;
}

function readingsOfUrlOrCode(
	markers: CommentMarker[],
	index: number,
): Reading[] {
	const region = markers[index]!;
	let next = index + 1;
	while (next < markers.length && markers[next]!.start < region.end) next++;

	const hasUnpairedPercentInUrl =
		region.kind === "bareUrl" && (next - index - 1) % 2 === 1;
	return [
		{
			cost: hasUnpairedPercentInUrl ? PAIRING_COST.unpairedPercentShown : 0,
			next,
		},
		{ cost: PAIRING_COST.commentStartsInsideUrlOrCode, next: index + 1 },
	];
}

function readingsAt(markers: CommentMarker[], index: number): Reading[] {
	switch (markers[index]!.kind) {
		case "text":
		case "htmlOrMath":
			return readingsOfPercent(markers, index);
		case "escapedPercent":
			return readingsOfEscapedPercent(markers, index);
		case "bareUrl":
		case "indentedCode":
			return readingsOfUrlOrCode(markers, index);
	}
}

function chooseCheapestPairs(
	markers: CommentMarker[],
): Array<[CommentMarker, CommentMarker]> {
	const cheapestFrom: Reading[] = [];
	cheapestFrom[markers.length] = { cost: 0, next: markers.length };

	for (let index = markers.length - 1; index >= 0; index--) {
		cheapestFrom[index] = readingsAt(markers, index)
			.map((reading) => ({
				...reading,
				cost: reading.cost + cheapestFrom[reading.next]!.cost,
			}))
			.reduce((a, b) => (b.cost < a.cost ? b : a));
	}

	const pairs: Array<[CommentMarker, CommentMarker]> = [];
	for (
		let index = 0;
		index < markers.length;
		index = cheapestFrom[index]!.next
	) {
		const { pair } = cheapestFrom[index]!;
		if (pair) pairs.push(pair);
	}
	return pairs;
}

function replaceComments(source: string, textReplacement: string): string {
	const markdown = source.replace(/^\uFEFF/, "");
	let result = "";
	let position = 0;

	for (const [opener, closer] of chooseCheapestPairs(
		findCommentMarkers(markdown),
	)) {
		result += markdown.slice(position, opener.start);
		position = closer.end;

		if (opener.kind === "htmlOrMath") {
			// HTML ブロックは空行で終わるので、コメントだけの行は行ごと消す。
			const lineStart = result.lastIndexOf("\n") + 1;
			const lineEnd = BLANK_LINE_END.exec(markdown.slice(position));
			if (lineEnd && BLANK_LINE_START.test(result.slice(lineStart))) {
				result = result.slice(0, lineStart);
				position += lineEnd[0].length;
			}
		} else if (!ENDS_WITH_BARE_URL.test(result)) {
			result += textReplacement;
		}
	}

	return result + markdown.slice(position);
}

export const remarkObsidian: Plugin<[], Root> = function () {
	const data = this.data();
	const micromarkExtensions =
		data.micromarkExtensions || (data.micromarkExtensions = []);
	const fromMarkdownExtensions =
		data.fromMarkdownExtensions || (data.fromMarkdownExtensions = []);

	micromarkExtensions.push(
		markSyntax(),
		fixedTextSyntax("obsidianEmptyComment", "%%%%"),
	);
	fromMarkdownExtensions.push(markFromMarkdown());

	const parse = this.parser;
	if (!parse) {
		throw new Error("remarkObsidian must be used after remark-parse");
	}

	// コメントを跡形なく消すと、`**文 %%…%%**` の強調が閉じなくなり、1行を占めるコメントが
	// 段落を2つに分ける。中身のない `%%%%` を残し、解析時に捨てる。
	this.parser = (document, file) =>
		parse(replaceComments(document, "%%%%"), file);
};

export function stripObsidianComments(markdown: string): string {
	return replaceComments(markdown, "");
}
