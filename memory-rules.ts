// The memory's texts and search as pure functions.

import type { Entry } from "./memory-contract.ts";

/** What new notes start with: headings an exact replacement can find. */
export const NOTES_START = `# Project notes

## Goal

## Now

## Preferences

## Facts
`;

/** How much of the notes, how many decisions and how much of each reason every request carries. */
export const BRIEF_NOTES_MAX = 12_000;
export const BRIEF_DECISIONS = 30;
export const BRIEF_WHY_MAX = 300;

const day = (at: number): string => new Date(at).toISOString().slice(0, 10);
const oneLine = (text: string, max: number): string => {
	const line = text.replace(/\s+/g, " ").trim();
	return line.length > max ? `${line.slice(0, max)}…` : line;
};

/** The notes and the decisions in force (the newest first) as every request carries them. */
export function briefText(notes: string, decisions: readonly Entry[], more: boolean): string {
	const cut = notes.length > BRIEF_NOTES_MAX;
	const shown = cut
		? `${notes.slice(0, BRIEF_NOTES_MAX)}\n\n[Cut here: the notes are too long. Shorten them.]`
		: notes.trim();
	const lines = decisions.slice(0, BRIEF_DECISIONS).map((each) => {
		const why = each.body === "" ? "" : ` Why: ${oneLine(each.body, BRIEF_WHY_MAX)}`;
		return `- ${day(each.at)} [${each.id}] ${oneLine(each.title, 200)} (${each.by === "person" ? "the person's" : "yours"}).${why}`;
	});
	const older = more || decisions.length > BRIEF_DECISIONS ? '\n- Older ones: recall({ kind: "decision" }).' : "";
	return `${shown}\n\n# Decisions in force\n\n${lines.length === 0 ? "None recorded yet." : lines.join("\n")}${older}`;
}

/** Whether every word of `query` is in `entry`. */
export function matchesEntry(entry: Pick<Entry, "title" | "body">, query: string): boolean {
	const text = `${entry.title}\n${entry.body}`.toLowerCase();
	return query
		.toLowerCase()
		.split(/\s+/)
		.every((word) => text.includes(word));
}
