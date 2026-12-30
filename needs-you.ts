// The sessions with a request waiting for the reader, from their Inbox: read again whenever the Inbox changes.

import { type RequestId, RequestInbox } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

const NONE: ReadonlySet<string> = new Set();
const PAGE = 50;

/** The ids of the sessions with a request the reader can answer now. */
export function useAsking(): ReadonlySet<string> {
	const hold = useHeld(RequestInbox, {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asking, setAsking] = useState(NONE);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for a new read.
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const found = new Set<string>();
			let after: RequestId | undefined;
			do {
				const page = await held.plain.actionablePage(
					{ limit: PAGE, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				for (const row of page.rows) found.add(row.workspace);
				after = page.next;
			} while (after !== undefined && current);
			return found;
		}).then((read) => {
			if (current && read.kind === "done") setAsking(read.value);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return asking;
}
