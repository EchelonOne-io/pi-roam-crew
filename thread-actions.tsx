// Putting a thread away from the crew's list: Archive at once (asked first while it works, as it stops), Delete always
// asked, and in the archived fold Restore and Delete. All are the crew place's Move, as the sidebar's own; without it,
// none show. The question is the screen's, not the row's: a thread deleted takes its row away while the question closes.

import { IconButton } from "@earendil-works/elanor-react";
import { sessionOf, type Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ArchiveIcon,
	ConfirmSheet,
	DeleteIcon,
	ErrorLine,
	UnarchiveIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import styles from "./crew.module.css";
import { messages } from "./messages.ts";

/** The crew place's Move: what archives, restores and deletes what is in it. */
export type Move = Access<typeof Workspace, "move">;
/** What the screen asks before it is done. */
export type Question = {
	readonly kind: "archive" | "delete" | "delete-archived";
	readonly workspace: WorkspaceId;
	readonly name: string;
};

/** A thread's actions at its row's end: a live one's, or an archived one's. */
export function ThreadActions({
	thread: { workspace, name },
	state,
	move,
	onAsk,
}: {
	readonly thread: { readonly workspace: WorkspaceId; readonly name: string };
	readonly state: "working" | "resting" | "archived";
	readonly move: Move;
	readonly onAsk: (question: Question) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(move);
	const archived = state === "archived";
	return (
		<>
			<span className={styles.actions}>
				<IconButton
					aria-label={archived ? t("restoreThread", name) : t("archiveThread", name)}
					{...(archived ? { "data-crew-restore": workspace } : { "data-crew-archive": workspace })}
					density="compact"
					hierarchy="tertiary"
					onClick={() =>
						state === "working"
							? onAsk({ kind: "archive", workspace, name })
							: action.run((ctx) => move.archiveWorkspace({ workspace, archived: !archived }, ctx))
					}
				>
					{archived ? <UnarchiveIcon /> : <ArchiveIcon />}
				</IconButton>
				<IconButton
					aria-label={t("deleteThread", name)}
					data-crew-delete={workspace}
					density="compact"
					hierarchy="tertiary"
					onClick={() => onAsk({ kind: archived ? "delete-archived" : "delete", workspace, name })}
				>
					<DeleteIcon />
				</IconButton>
			</span>
			<ErrorLine text={action.error} />
		</>
	);
}

/** The question before a working thread is archived or any is deleted. */
export function ThreadQuestion({
	question: { kind, workspace, name },
	move,
	onClose,
}: {
	readonly question: Question;
	readonly move: Move;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const data = { "data-crew-ask": "" };
	if (kind === "archive")
		return (
			<ConfirmSheet
				act={t("archive")}
				danger={false}
				data={data}
				onClose={onClose}
				onConfirm={(ctx) => move.archiveWorkspace({ workspace, archived: true }, ctx)}
				text={t("archiveWorkingText")}
				title={t("archiveTitle", name)}
			/>
		);
	return (
		<ConfirmSheet
			act={t("delete")}
			data={data}
			onClose={onClose}
			onConfirm={(ctx) => move.removeWorkspace({ workspace }, ctx)}
			text={
				<>
					{t("deleteText")}
					{kind === "delete" ? <FilesStay workspace={workspace} /> : null}
				</>
			}
			title={t("deleteTitle", name)}
		/>
	);
}

/** Where a deleted thread's own files stay: nothing lists them any more. An archived one's place can't be read. */
function FilesStay({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(sessionOf(workspace), undefined);
	const folder = where.kind === "ready" ? (where.chosen?.folder ?? "") : "";
	return /_worktrees[/\\]/.test(folder) ? <span className={styles.files}>{t("filesStay", folder)}</span> : null;
}
