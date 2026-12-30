// The crew's rules as pure functions: a thread's slug, when a quiet thread's news is due, and what a report says.

import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { Outcome } from "./contract.ts";

/** A thread must have been quiet this long before its news is read: a follow-up run starts well within it. */
export const SETTLE_MS = 3_000;
/** After a person wrote to a thread themselves, the lead hears once that conversation has rested this long. */
export const DIRECT_MS = 120_000;
/** The longest answer a report carries; the lead reads the rest with `answers`. */
export const REPORT_MAX = 20_000;

/** `name` as a branch's and folder's last part; `""` where it has no letter or digit. */
export function slugOf(name: string): string {
	return name
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 50)
		.replace(/-+$/, "");
}

/** What the server's lists say of a session now. */
export type Facts = { readonly touchedAt: EpochMs; readonly summary: SessionSummary };

/** What was last reported of a thread: its newest answer's time, and the `touchedAt` of its last failure or stop. */
export type Reported = { readonly answered: number; readonly ended: number };

/** What of `facts` the lead hasn't heard: nothing while the thread works. */
export function newsOf(facts: Facts, reported: Reported): Outcome | undefined {
	const { run, busy, answeredAt } = facts.summary;
	if (busy > 0 || run === "busy") return undefined;
	if ((run === "failed" || run === "stopped") && facts.touchedAt !== reported.ended) return run;
	return answeredAt > reported.answered ? "finished" : undefined;
}

/** The part of `facts` that restarts the quiet time when it changes. */
export function stirOf({ touchedAt, summary: { run, busy, answeredAt } }: Facts): string {
	return `${touchedAt}:${run}:${busy}:${answeredAt}`;
}

/** The text of the answers since the last report, bounded. */
export function reportBody(answers: readonly string[], outcome: Outcome, reason: string | undefined): string {
	const said = answers.join("\n\n---\n\n");
	const cut = said.length > REPORT_MAX ? `${said.slice(0, REPORT_MAX)}\n\n[Cut. Read the rest with answers.]` : said;
	if (outcome === "finished") return cut === "" ? "It finished without a text answer. Check its work." : cut;
	const why =
		outcome === "failed" ? `It failed${reason === undefined ? "" : ` (${reason})`}.` : "Its run was stopped.";
	return cut === "" ? why : `${cut}\n\n${why}`;
}
