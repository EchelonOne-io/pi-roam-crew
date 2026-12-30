// A crew screen's piece of the address: nothing (the lead), `t/<session>` (a thread) or `memory`.

import { checkValue, SessionId } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

/** What the screen shows: a thread, the crew's memory, or `null` for the lead. */
export type CrewShows = SessionId | "memory" | null;

export const crewRoute: RouteShape<CrewShows> = {
	parse: (segments) => {
		if (segments.length === 0) return { value: null, inner: [] };
		const [kind, session, ...rest] = segments;
		if (kind === "memory" && session === undefined) return { value: "memory", inner: [] };
		if (kind !== "t" || rest.length > 0 || checkValue(SessionId, session) !== undefined) return undefined;
		return { value: session as SessionId, inner: [] };
	},
	format: (session) => (session === null ? [] : session === "memory" ? ["memory"] : ["t", session]),
};
