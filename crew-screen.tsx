// A crew's screen: the lead and its threads in a column beside the session shown, whole (`SessionFrame`: its chat,
// changes, terminals, header). On a phone the session fills the screen under a bar that opens the list as a sheet. The
// same screen is the project's view (the crew right below it) and the crew place's own.

import { Button } from "@earendil-works/elanor-react";
import { bool, idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChevronRightIcon,
	ErrorLine,
	GroupIcon,
	MenuBookIcon,
	NotAvailable,
	plugin,
	SheetFrame,
	useAction,
	useArchived,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	useSheet,
	useThing,
	useThings,
	useWorkspace,
	type ViewRoute,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { SessionMark, TimeAgo, useFailureWords } from "@earendil-works/pi-roam/v1/web/sessions";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crew, CrewControl } from "./contract.ts";
import styles from "./crew.module.css";
import type { CrewShows } from "./crew-route.ts";
import { CrewMemory } from "./memory-contract.ts";
import { MEMORY_READ, MemoryScreen } from "./memory-screen.tsx";
import { messages } from "./messages.ts";
import { useAsking } from "./needs-you.ts";
import { OpenThread } from "./open-thread.ts";
import { crewPlugin } from "./plugin.ts";
import { SetUpCard } from "./set-up.tsx";
import { type Move, type Question, ThreadActions, ThreadQuestion } from "./thread-actions.tsx";
import { countsOf, GROUPS, type Group, type ThreadRow, threadRows } from "./threads.ts";

const CHILDREN = ["children"] as const;
const CONTROL = ["lead", "threads"] as const;
const NO_THREADS: readonly SessionId[] = [];
type Route = ViewRoute<CrewShows>;

/** The project's view: its crew's screen, or the way to set one up. */
export function ProjectCrewScreen({ workspace, held, route }: WorkspaceViewProps<readonly ["children"], CrewShows>) {
	const crew = held.data.children.rows.find((row) => row.kind === Crew.name && row.presence.kind === "present");
	if (crew === undefined) return <SetUpCard project={workspace} />;
	return <CrewScreen crew={crew.workspace} key={crew.workspace} route={route} />;
}

/** The crew place's own view. */
export function CrewPlaceScreen({ workspace, route }: WorkspaceViewProps<readonly [], CrewShows>) {
	return <CrewScreen crew={workspace} route={route} />;
}

function CrewScreen({ crew, route }: { readonly crew: WorkspaceId; readonly route: Route }) {
	const { t } = useMessages(messages);
	const place = useWorkspace(crew, CHILDREN);
	const controls = useThings(crew, { kind: CrewControl, from: "here" });
	const control = controls.kind === "ready" ? controls.rows[0] : undefined;
	const thing = useThing(CrewControl, crew, control === undefined ? undefined : idOf(CrewControl, control), CONTROL);
	const asking = useAsking();
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const lead = thing.kind === "ready" ? thing.held.data.lead : null;
	const children = place.kind === "ready" ? place.held.data.children.rows : undefined;
	const threads = thing.kind === "ready" ? thing.held.data.threads : NO_THREADS;
	const started = useMemo(() => new Set<string>(threads), [threads]);
	const rows = useMemo(() => threadRows(children ?? [], lead, started, asking), [children, lead, started, asking]);
	const { close } = sheet;
	const open = useCallback(
		(session: CrewShows) => {
			close();
			if (session === route.value) return;
			// From the lead to a thread is a step Back undoes; from thread to thread takes its place.
			if (route.value === null || session === null) route.go(session);
			else route.replace(session);
		},
		[close, route],
	);
	const [asked, setAsked] = useState<Question>();
	// The thread shown left the crew (archived or deleted, here or anywhere): the lead takes its place, once no sheet's
	// step is above it. One never seen here stays as it was asked for: the address may name another place's session.
	const wanted = route.value;
	const here = wanted !== null && children?.some((row) => (row.workspace as string) === wanted) === true;
	const seen = useRef<CrewShows>(null);
	const covered = asked !== undefined || sheet.isOpen("threads");
	useEffect(() => {
		if (here) seen.current = wanted;
		else if (children !== undefined && !covered && wanted !== null && seen.current === wanted) route.replace(null);
	}, [here, wanted, children, covered, route]);
	if (place.kind === "failed") return <ErrorLine text={place.error} />;
	if (place.kind === "unavailable") return <NotAvailable />;
	if (place.kind !== "ready" || children === undefined || thing.kind !== "ready") return null;
	const shown = route.value ?? lead;
	const leadLives = lead !== null && children.some((row) => (row.workspace as string) === lead);
	const list = (
		<ThreadList
			crew={crew}
			lead={lead}
			move={place.held.can.move}
			onAsk={setAsked}
			onOpen={open}
			rows={rows}
			shown={shown}
		/>
	);
	const counts = countsOf(rows);
	return (
		<div className={styles.screen} data-crew={crew}>
			{narrow ? (
				<button className={styles.bar} data-crew-bar="" onClick={() => sheet.open("threads")} type="button">
					<span className={styles.barName}>{t("threads")}</span>
					<span className={styles.quiet}>{t("summary", counts.working, counts.needsYou)}</span>
				</button>
			) : (
				<nav aria-label={t("threads")} className={styles.column}>
					{list}
				</nav>
			)}
			<div className={styles.session}>
				{shown === "memory" ? (
					<OpenThread value={open}>
						<Memory crew={crew} />
					</OpenThread>
				) : shown === null ? (
					<p className={styles.note}>{t("settingUp")}</p>
				) : shown === lead && !leadLives ? (
					<p className={styles.note}>{t("leadGone")}</p>
				) : (
					<OpenThread value={open}>
						<SessionFrame key={shown} session={shown} />
					</OpenThread>
				)}
			</div>
			{narrow && sheet.isOpen("threads") ? (
				<SheetFrame onClose={close} title={t("threads")}>
					{list}
				</SheetFrame>
			) : null}
			{asked === undefined || place.held.can.move === undefined ? null : (
				<ThreadQuestion move={place.held.can.move} onClose={() => setAsked(undefined)} question={asked} />
			)}
		</div>
	);
}

/** The crew's memory in the session's place. */
function Memory({ crew }: { readonly crew: WorkspaceId }) {
	const found = useThings(crew, { kind: CrewMemory, from: "here" });
	const row = found.kind === "ready" ? found.rows[0] : undefined;
	const memory = useThing(CrewMemory, crew, row === undefined ? undefined : idOf(CrewMemory, row), MEMORY_READ);
	if (memory.kind === "failed") return <ErrorLine text={memory.error} />;
	if (memory.kind === "unavailable") return <NotAvailable />;
	return memory.kind === "ready" ? <MemoryScreen held={memory.held} /> : null;
}

function ThreadList({
	crew,
	lead,
	rows,
	shown,
	move,
	onOpen,
	onAsk,
}: {
	readonly crew: WorkspaceId;
	readonly lead: SessionId | null;
	readonly rows: readonly ThreadRow[];
	readonly shown: CrewShows;
	readonly move: Move | undefined;
	readonly onOpen: (session: CrewShows) => void;
	readonly onAsk: (question: Question) => void;
}) {
	const { t } = useMessages(messages);
	const [archived, setArchived] = useState(false);
	return (
		<div className={styles.list} data-crew-list="">
			<button
				aria-current={shown === lead ? "page" : undefined}
				className={styles.row}
				data-crew-lead=""
				onClick={() => onOpen(null)}
				type="button"
			>
				<span className={styles.mark}>
					<GroupIcon />
				</span>
				<span className={styles.name}>{t("lead")}</span>
			</button>
			<button
				aria-current={shown === "memory" ? "page" : undefined}
				className={styles.row}
				data-crew-memory-row=""
				onClick={() => onOpen("memory")}
				type="button"
			>
				<span className={styles.mark}>
					<MenuBookIcon />
				</span>
				<span className={styles.name}>{t("memory")}</span>
			</button>
			{rows.length === 0 ? <p className={styles.note}>{t("noThreads")}</p> : null}
			{GROUPS.map((group) => {
				const inGroup = rows.filter((row) => row.group === group);
				return inGroup.length === 0 ? null : (
					<GroupOf foldable={FOLDABLE.has(group)} group={group} key={group} rows={inGroup} shown={shown}>
						{(row) => (
							<Thread
								current={row.session === shown}
								key={row.session}
								move={move}
								onAsk={onAsk}
								onOpen={onOpen}
								row={row}
							/>
						)}
					</GroupOf>
				);
			})}
			<button
				aria-expanded={archived}
				className={styles.fold}
				onClick={() => setArchived((before) => !before)}
				type="button"
			>
				{t("archived")}
				<ChevronRightIcon />
			</button>
			{archived ? <Archived crew={crew} move={move} onAsk={onAsk} /> : null}
		</div>
	);
}

/** The groups that only grow: what is over folds away. What needs the reader or runs always shows. */
const FOLDABLE: ReadonlySet<Group> = new Set(["review", "done"]);

/** Whether a group is folded, by group: the person's own on this device, in every crew alike. */
const Folded = plugin(crewPlugin.name).pageSlot("group-folded", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** One group of the list under its heading; folded, its count and only the thread shown beside it, if it is there. */
function GroupOf({
	group,
	foldable,
	rows,
	shown,
	children,
}: {
	readonly group: Group;
	readonly foldable: boolean;
	readonly rows: readonly ThreadRow[];
	readonly shown: CrewShows;
	readonly children: (row: ThreadRow) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const [kept, setFolded] = usePageSlot(Folded, group);
	const folded = foldable && kept;
	return (
		<section aria-label={t(group)} data-crew-group={group}>
			{foldable ? (
				<button
					aria-expanded={!folded}
					className={styles.fold}
					data-crew-fold={group}
					onClick={() => setFolded(!folded)}
					type="button"
				>
					<span>
						{t(group)} <span className={styles.count}>{rows.length}</span>
					</span>
					<ChevronRightIcon />
				</button>
			) : (
				<h3 className={styles.heading}>{t(group)}</h3>
			)}
			{(folded ? rows.filter((row) => row.session === shown) : rows).map(children)}
		</section>
	);
}

/** Each group's mark, as the sidebar draws a session's. */
const MARKS = { needsYou: "unread", failed: "failed", working: "working", review: "unread", done: "idle" } as const;

const Thread = memo(function Thread({
	row,
	current,
	move,
	onOpen,
	onAsk,
}: {
	readonly row: ThreadRow;
	readonly current: boolean;
	readonly move: Move | undefined;
	readonly onAsk: (question: Question) => void;
	readonly onOpen: (session: SessionId) => void;
}) {
	const why = useFailureWords(row.reason === undefined ? undefined : { reason: row.reason });
	const group: Group = row.group;
	return (
		<div className={styles.item}>
			<button
				aria-current={current ? "page" : undefined}
				className={styles.row}
				data-crew-thread={row.session}
				onClick={() => onOpen(row.session)}
				type="button"
			>
				<span className={styles.mark}>
					{group === "done" ? null : <SessionMark reason={row.reason} status={MARKS[group]} />}
				</span>
				<span className={styles.name}>{row.name}</span>
				<TimeAgo at={row.touchedAt as never} className={styles.time} />
				{group === "failed" && why !== undefined ? <span className={styles.why}>{why}</span> : null}
			</button>
			{move === undefined ? null : (
				<ThreadActions
					move={move}
					onAsk={onAsk}
					state={group === "working" ? "working" : "resting"}
					thread={{ workspace: row.session, name: row.name }}
				/>
			)}
		</div>
	);
});

/** The crew's archived sessions, each to restore or delete. */
function Archived({
	crew,
	move,
	onAsk,
}: {
	readonly crew: WorkspaceId;
	readonly move: Move | undefined;
	readonly onAsk: (question: Question) => void;
}) {
	const { t } = useMessages(messages);
	const archived = useArchived(crew);
	if (archived.kind === "failed") return <ErrorLine text={archived.error} />;
	if (archived.kind !== "ready") return null;
	return (
		<>
			{archived.rows.map((row) => (
				<div className={styles.item} data-crew-archived={row.workspace} key={row.workspace}>
					<div className={styles.past}>
						<span className={styles.name}>{row.name}</span>
						<TimeAgo at={row.archivedAt} className={styles.time} />
					</div>
					{move === undefined ? null : <ThreadActions move={move} onAsk={onAsk} state="archived" thread={row} />}
				</div>
			))}
			{archived.moreAfter ? <More more={archived.more} text={t("more")} /> : null}
		</>
	);
}

function More({
	more,
	text,
}: {
	readonly more: Parameters<ReturnType<typeof useAction>["run"]>[0];
	readonly text: string;
}) {
	const action = useAction();
	return (
		<>
			<Button hierarchy="tertiary" onClick={() => action.run(more)} pending={action.pending}>
				{text}
			</Button>
			<ErrorLine text={action.error} />
		</>
	);
}
