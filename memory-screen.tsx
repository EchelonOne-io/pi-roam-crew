// The crew's memory for people: the notes to read and edit, the decisions in force, and the history with a search.
// Shown in the crew's screen, or on its own as the memory thing's view.

import { Button, IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	SearchField,
	TextEditor,
	type ThingViewProps,
	useAction,
	useCollabText,
	useErrorText,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useContext, useEffect, useState } from "react";
import styles from "./memory.module.css";
import { type CrewMemory, type Entry, type EntryKind, NotesText } from "./memory-contract.ts";
import { messages } from "./messages.ts";
import { OpenThread } from "./open-thread.ts";

export const MEMORY_READ = ["decisions", "entries"] as const;
type Held = ThingViewProps<typeof CrewMemory, typeof MEMORY_READ>["held"];

const KINDS = {
	decision: "kindDecision",
	milestone: "kindMilestone",
	learned: "kindLearned",
	started: "kindStarted",
	finished: "kindFinished",
	failed: "kindFailed",
	stopped: "kindStopped",
} as const satisfies Record<EntryKind, string>;

export function MemoryScreen({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const [removing, setRemoving] = useState<Entry>();
	const edit = held.can.edit;
	const decisions = held.data.decisions.rows;
	return (
		<div className={styles.memory} data-crew-memory="">
			<section>
				<h2>{t("notes")}</h2>
				<p className={styles.about}>{t("notesAbout")}</p>
				<Notes held={held} />
			</section>
			<section data-crew-decisions="">
				<h2>{t("decisions")}</h2>
				{decisions.length === 0 ? <p className={styles.about}>{t("noDecisions")}</p> : null}
				<ul className={styles.entries}>
					{decisions.map((entry) => (
						<Row entry={entry} key={entry.id} onRemove={edit === undefined ? undefined : setRemoving} plain />
					))}
				</ul>
			</section>
			<History held={held} onRemove={edit === undefined ? undefined : setRemoving} />
			{removing === undefined || edit === undefined ? null : (
				<ConfirmSheet
					act={t("removeAct")}
					onClose={() => setRemoving(undefined)}
					onConfirm={(ctx) => edit.remove({ id: removing.id }, ctx)}
					text={t("removeText", removing.title)}
					title={t("removeTitle")}
				/>
			)}
		</div>
	);
}

function Notes({ held }: { readonly held: Held }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const text = useCollabText(NotesText, held.can.read, held.can.edit);
	if (text.kind === "failed") return <ErrorLine text={errorText(text.error)} />;
	if (text.kind !== "open") return null;
	return <TextEditor className={styles.notes} label={t("notes")} language="markdown" text={text} />;
}

/** The newest entries, live; with words, what a search of the whole history finds. */
function History({ held, onRemove }: { readonly held: Held; readonly onRemove: ((entry: Entry) => void) | undefined }) {
	const { t } = useMessages(messages);
	const [words, setWords] = useState("");
	const [found, setFound] = useState<{ readonly rows: readonly Entry[]; readonly more: boolean }>();
	const { overlap } = useAction(held);
	const read = held.can.read;
	const live = held.data.entries;
	const asked = words.trim();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new or removed entry is searched for again.
	useEffect(() => {
		if (asked === "" || read === undefined) {
			setFound(undefined);
			return;
		}
		let current = true;
		const timer = setTimeout(() => {
			void overlap((ctx) => read.recall({ query: asked, limit: 50 }, ctx)).then((answer) => {
				if (current && answer.kind === "done") setFound({ rows: answer.value.entries, more: answer.value.more });
			});
		}, 200);
		return () => {
			current = false;
			clearTimeout(timer);
		};
	}, [asked, read, live.rows, overlap]);
	const action = useAction(held);
	const [older, setOlder] = useState<readonly Entry[]>([]);
	const [end, setEnd] = useState(false);
	const rows = asked === "" ? [...live.rows, ...older] : (found?.rows ?? []);
	const last = rows.at(-1);
	const more = asked === "" ? live.rows.length >= 100 && !end : false;
	return (
		<section data-crew-history="">
			<h2>{t("history")}</h2>
			<SearchField
				autoFocus={false}
				clearLabel={t("clear")}
				onChange={setWords}
				placeholder={t("search")}
				value={words}
			/>
			{rows.length === 0 && (asked === "" || found !== undefined) ? (
				<p className={styles.about}>{asked === "" ? t("noHistory") : t("noMatch")}</p>
			) : null}
			<ul className={styles.entries}>
				{rows.map((entry) => (
					<Row entry={entry} key={entry.id} onRemove={onRemove} />
				))}
			</ul>
			{more && last !== undefined && read !== undefined ? (
				<Button
					hierarchy="tertiary"
					onClick={() =>
						action.run(async (ctx) => {
							const next = await read.recall({ before: last.id, limit: 50 }, ctx);
							setOlder((before) => [...before, ...next.entries]);
							setEnd(!next.more);
						})
					}
					pending={action.pending}
				>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={action.error} />
		</section>
	);
}

function Row({
	entry,
	plain,
	onRemove,
}: {
	readonly entry: Entry;
	/** In the list of decisions: its kind goes without saying. */
	readonly plain?: boolean;
	readonly onRemove: ((entry: Entry) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const openHere = useContext(OpenThread);
	const { id, kind, title, body, by, at, thread, replacedBy } = entry;
	const open = (session: SessionId) =>
		openHere === undefined ? links.open({ kind: "workspace", workspace: session }) : openHere(session);
	return (
		<li className={styles.entry} data-crew-entry={id} data-kind={kind}>
			<div className={styles.head}>
				<span className={replacedBy === null ? styles.title : styles.replaced}>{title}</span>
				{onRemove === undefined ? null : (
					<IconButton
						aria-label={t("remove", title)}
						density="compact"
						hierarchy="tertiary"
						onClick={() => onRemove(entry)}
					>
						<DeleteIcon />
					</IconButton>
				)}
			</div>
			<div className={styles.facts}>
				{plain ? null : <span data-kind-name={kind}>{t(KINDS[kind])}</span>}
				{by === "crew" ? null : <span>{by === "person" ? t("yours") : t("leads")}</span>}
				{replacedBy === null ? null : <span>{t("replaced")}</span>}
				<TimeAgo at={at} />
			</div>
			{body === "" ? null : plain ? (
				<p className={styles.why}>{body}</p>
			) : (
				<details className={styles.why}>
					<summary>{body.split("\n").find((line) => line.trim() !== "")}</summary>
					<div className={styles.full}>{body}</div>
				</details>
			)}
			{thread === null ? null : (
				<Button hierarchy="tertiary" onClick={() => open(thread)}>
					{t("openThread")}
				</Button>
			)}
		</li>
	);
}

/** The memory thing's own view. */
export function MemoryView({ held }: ThingViewProps<typeof CrewMemory, typeof MEMORY_READ>) {
	return <MemoryScreen held={held} />;
}
