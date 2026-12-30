// The memory's pure rules: what every request carries, bounded, and what a search finds.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Entry } from "../memory-contract.ts";
import { BRIEF_DECISIONS, BRIEF_NOTES_MAX, briefText, matchesEntry } from "../memory-rules.ts";

const decision = (n: number, body = ""): Entry => ({
	id: `d${n}`,
	kind: "decision",
	title: `Decision ${n}`,
	body,
	by: "person",
	at: Date.UTC(2026, 0, 2) as Entry["at"],
	thread: null,
	replacedBy: null,
});

it("carries the notes and each decision with its id, day, owner and reason", () => {
	const text = briefText("# Notes\nShip it.", [decision(1, "It is\nfaster.")], false);
	assert.match(text, /Ship it\./);
	assert.match(text, /- 2026-01-02 \[d1\] Decision 1 \(the person's\)\. Why: It is faster\./);
	assert.match(briefText("", [], false), /None recorded yet/);
});

it("stays bounded however much is stored, and says what it left out", () => {
	const many = Array.from({ length: BRIEF_DECISIONS + 5 }, (_, n) => decision(n, "x".repeat(5_000)));
	const text = briefText("n".repeat(BRIEF_NOTES_MAX * 3), many, true);
	assert.ok(text.length < BRIEF_NOTES_MAX + BRIEF_DECISIONS * 600);
	assert.match(text, /the notes are too long/);
	assert.match(text, /Older ones: recall/);
});

it("finds an entry by all of its words, in any order and case", () => {
	const entry = { title: "Use Postgres", body: "SQLite locks under load." };
	assert.ok(matchesEntry(entry, "locks postgres"));
	assert.ok(!matchesEntry(entry, "postgres mysql"));
});
