// What a project's crew is doing, on a second line under the project's name in the sidebar, so a folded project still
// says it: how many threads need the reader, failed, work, and wait to be looked at, and
// whether the lead itself works. Nothing at rest, and nothing for a
// project without a crew.
//
// The coding app gives a row's own words a cell at its end, which ⋯ covers while the row is pointed at. The line goes
// into the row itself instead, by a portal, as an item of the row's grid below its name (`crew.module.css`). The row's
// link covers the whole row, this line too, so a press on it opens the project. Where that row isn't found (another
// look of the rail), the words stay in the cell.

import { idOf, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	createPortal,
	useMessages,
	useSelection,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { useCallback, useMemo, useState } from "react";
import { CrewControl, CrewPlaces } from "./contract.ts";
import styles from "./crew.module.css";
import { messages } from "./messages.ts";
import { useAsking } from "./needs-you.ts";
import { crewPlugin } from "./plugin.ts";
import { statusOf } from "./threads.ts";

const CHILDREN = ["children"] as const;
const CONTROL = ["lead", "threads"] as const;
const NO_THREADS: readonly SessionId[] = [];
/** One list of every crew for all the rows, on a screen of its own. */
const EVERY_CREW = { workspace: PI_WORKSPACE, screen: crewPlugin.id("rail") } as const;

/** A project row's end: its crew's status, drawn under its name. */
export function ProjectLine({ row }: { readonly row: RailRow }) {
	const crews = useSelection(CrewPlaces, EVERY_CREW);
	const crew = crews.kind === "ready" ? crews.rows.find(({ parent }) => parent === row.workspace)?.row : undefined;
	return crew === undefined ? null : <CrewStatus crew={crew} key={crew} />;
}

function CrewStatus({ crew }: { readonly crew: WorkspaceId }) {
	const place = useWorkspace(crew, CHILDREN);
	const controls = useThings(crew, { kind: CrewControl, from: "here" });
	const control = controls.kind === "ready" ? controls.rows[0] : undefined;
	const thing = useThing(CrewControl, crew, control === undefined ? undefined : idOf(CrewControl, control), CONTROL);
	const asking = useAsking();
	const lead = thing.kind === "ready" ? thing.held.data.lead : null;
	const threads = thing.kind === "ready" ? thing.held.data.threads : NO_THREADS;
	const children = place.kind === "ready" && thing.kind === "ready" ? place.held.data.children.rows : undefined;
	const status = useMemo(
		() => (children === undefined ? undefined : statusOf(children, lead, new Set<string>(threads), asking)),
		[children, lead, threads, asking],
	);
	const [line, setLine] = useState<Element | null>(null);
	const found = useCallback(
		(mark: HTMLElement | null) => setLine(mark?.closest(":has(> [data-coding-row])") ?? null),
		[],
	);
	if (status === undefined) return null;
	const words = (
		<StatusWords
			className={line === null ? undefined : styles.below}
			data={{ "data-crew-status": crew }}
			status={status}
		/>
	);
	return (
		<>
			<span hidden ref={found} />
			{line === null ? words : createPortal(words, line)}
		</>
	);
}

/** What needs the reader, failed, works and waits to be looked at, in words; nothing at rest. */
export function StatusWords({
	status: { needsYou, failed, working, review, leadWorks },
	className,
	data,
}: {
	readonly status: ReturnType<typeof statusOf>;
	readonly className?: string | undefined;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
}) {
	const { t } = useMessages(messages);
	if (needsYou + failed + working + review === 0 && !leadWorks) return null;
	return (
		<span className={`${styles.status} ${className ?? ""}`} {...data}>
			{needsYou > 0 ? (
				<span className={styles.statusNeeds} data-status="needsYou">
					{t("statusNeedsYou", needsYou)}
				</span>
			) : null}
			{failed > 0 ? (
				<span className={styles.statusFailed} data-status="failed">
					{t("statusFailed", failed)}
				</span>
			) : null}
			{leadWorks ? (
				<span data-status="lead">
					<SessionMark reason={undefined} status="working" />
					{t("statusLead")}
				</span>
			) : null}
			{working > 0 ? (
				<span data-status="working">
					<SessionMark reason={undefined} status="working" />
					{t("statusWorking", working)}
				</span>
			) : null}
			{review > 0 ? (
				<span data-status="review">
					<SessionMark reason={undefined} status="unread" />
					{t("statusReview", review)}
				</span>
			) : null}
		</span>
	);
}
