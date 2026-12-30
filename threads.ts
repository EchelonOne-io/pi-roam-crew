// The threads as the page groups them: pure, over a crew's children as its reader sees them.

import type { ChildRow, SessionId } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";

/** The groups, in the order they show. */
export const GROUPS = ["needsYou", "failed", "working", "review", "done"] as const;
export type Group = (typeof GROUPS)[number];

export type ThreadRow = {
	readonly session: SessionId;
	readonly name: string;
	readonly touchedAt: number;
	readonly group: Group;
	readonly reason: string | undefined;
};

/**
 * `children`'s sessions but the `lead`, the newest first; `started`: those the lead started; `asking`: those with a
 * request waiting for the reader.
 */
export function threadRows(
	children: readonly ChildRow[],
	lead: SessionId | null,
	started: ReadonlySet<string>,
	asking: ReadonlySet<string>,
): readonly ThreadRow[] {
	return children
		.flatMap((row): ThreadRow[] => {
			if (row.kind !== SessionWorkspace.name || row.presence.kind !== "present") return [];
			// A child of the session kind is a session.
			const session = row.workspace as unknown as SessionId;
			if (session === lead) return [];
			const reason = row.presence.summary?.reason;
			return [
				{
					session,
					name: row.name,
					touchedAt: row.presence.touchedAt,
					group: groupOf(row.presence, started.has(session), asking.has(session)),
					reason: typeof reason === "string" ? reason : undefined,
				},
			];
		})
		.sort((a, b) => b.touchedAt - a.touchedAt);
}

function groupOf(presence: Extract<ChildRow["presence"], { kind: "present" }>, started: boolean, asks: boolean): Group {
	if (asks) return "needsYou";
	const status = markOf(presence);
	if (status === "failed" || status === "working") return status;
	if (status === "unread") return "review";
	// Pi calls a session never opened read. One the lead started and nobody opened since is still to be looked at.
	const unopened =
		started && presence.marks[ReadAt.name] === undefined && Number(presence.summary?.answeredAt ?? 0) > 0;
	return unopened ? "review" : "done";
}

/** How many threads are in each group. */
export function countsOf(rows: readonly ThreadRow[]): Readonly<Record<Group, number>> {
	const counts = { needsYou: 0, failed: 0, working: 0, review: 0, done: 0 };
	for (const row of rows) counts[row.group]++;
	return counts;
}

/**
 * What a project's row says of its crew: its threads' counts, with the lead's own request or failure among them, and
 * whether the lead itself works, said apart: it is no thread. Its answers count nowhere.
 */
export function statusOf(
	children: readonly ChildRow[],
	lead: SessionId | null,
	started: ReadonlySet<string>,
	asking: ReadonlySet<string>,
): Readonly<Record<Group, number>> & { readonly leadWorks: boolean } {
	const all = threadRows(children, null, started, asking);
	const counts = countsOf(all.filter((row) => row.session !== lead));
	const own = all.find((row) => row.session === lead)?.group;
	const leadWorks = own === "working";
	if (own !== "needsYou" && own !== "failed") return { ...counts, leadWorks };
	return { ...counts, [own]: counts[own] + 1, leadWorks };
}
