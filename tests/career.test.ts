import assert from "node:assert/strict";
import test from "node:test";
import { parseCareer } from "../src/lib/career";

test("reads career items, allowing blank optional fields", () => {
	const [item] = parseCareer({
		career: [
			{ start: "2026-03-16", end: null, title: "入会", description: null },
		],
	});

	assert.equal(item.title, "入会");
	assert.equal(item.dates.start.toISOString().slice(0, 10), "2026-03-16");
	assert.equal(item.dates.end, null);
});

test("fails the build instead of publishing a broken or missing career", () => {
	for (const frontmatter of [
		{},
		{ career: null },
		{ career: [{ start: null, title: "入会" }] },
		{ career: [{ start: "not a date", title: "入会" }] },
		{ career: [{ start: "2026-03-16", title: "" }] },
	]) {
		assert.throws(() => parseCareer(frontmatter));
	}
});
