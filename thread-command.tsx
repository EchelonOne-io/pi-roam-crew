// `/thread` in the composer's `/` list: offered at the very start of a message in a crew's lead chat. A pick inserts
// `/thread ` as plain text; the lead's prompt tells it to dispatch a thread immediately.

import { type FacetSelf, idOf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { composerPart, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { CrewControl } from "./contract.ts";
import { messages } from "./messages.ts";
import { crewPlugin } from "./plugin.ts";

const THREAD_COMMAND = "thread";
const LEAD = ["lead"] as const;

/** Contributes `/thread` to the composer's `/` list when chatting with a crew's lead. */
export function threadCompletion(self: FacetSelf): void {
	composerPart(self, {
		slot: "suggestions",
		part: crewPlugin.id("thread-command"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("crew"), source: ThreadSource },
	});
}

function ThreadSource({ query, where, scope, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const { session } = where;
	const list = useThings(scope.workspace, { kind: CrewControl });
	const row = session === undefined || list.kind !== "ready" ? undefined : list.rows.findLast((each) => !each.hidden);
	const thing = row === undefined ? undefined : idOf(CrewControl, row);
	const hold = useThing(CrewControl, scope.workspace, thing, LEAD);
	const known = session === undefined || (list.kind !== "loading" && (thing === undefined || hold.kind !== "loading"));
	const isLead = session !== undefined && hold.kind === "ready" && hold.held.data.lead === session;
	const hint = t("threadCommandHint");
	useEffect(() => {
		const score = rankLabel(query, THREAD_COMMAND);
		const items =
			isLead && score > 0
				? [{ key: THREAD_COMMAND, label: THREAD_COMMAND, hint, score, insert: `/${THREAD_COMMAND} ` }]
				: [];
		report({ query, items, done: known });
	}, [query, report, isLead, known, hint]);
	return null;
}
