// The sessions of no project (those right in Pi) in the coding app's sidebar, under one line below the projects that
// opens them, folded until the person opens it: how many there are, what they are doing (as a project's crew says it),
// and, while folded, only the one shown in the main area. Each is the sidebar's own row, so its menu, its name's edit
// and its link are Pi's. The tree above leaves them out by this file's stylesheet alone, and only while this line is
// there: should it not draw, they are where Pi puts them. Pinned ones stay in Pinned.

import { SideNavigation } from "@earendil-works/elanor-react";
import { bool, type ChildRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ChevronRightIcon, ForumIcon, plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailSection,
	type HeldLevel,
	type RailModel,
	type RailRow,
	RailRowView,
	type RowPresence,
} from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, useMemo } from "react";
import { messages } from "./messages.ts";
import { useAsking } from "./needs-you.ts";
import styles from "./no-project.module.css";
import { crewPlugin } from "./plugin.ts";
import { StatusWords } from "./rail-status.tsx";
import { statusOf } from "./threads.ts";

/** Whether the line is open: the person's own, on this device. */
const Open = plugin(crewPlugin.name).pageSlot("no-project-open", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** The coding app's own mark on a session the person pinned (its Pinned section lists it). */
const PINNED = "pi.coding.pinned";
const NONE: ReadonlySet<string> = new Set();
/** One level in, as the rows below a project. */
const NESTED = { "--rail-depth": 1 } as CSSProperties;

/** Whether a session belongs under the line: all but the pinned ones, or one would show nowhere. */
const loose = ({ presence }: { readonly presence: ChildRow["presence"] | RowPresence }): boolean =>
	presence.kind !== "present" || presence.marks[PINNED] !== true;

function NoProject({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const level = model.source.useLevel(root, model.rootPath);
	// A sidebar drawn from a place of its own has no sessions of no project; what isn't read yet shows in the tree.
	if (level.kind !== "ready" || model.rootPath.length !== 1) return null;
	return <Sessions level={level.value} model={model} />;
}

function Sessions({ level, model }: { readonly level: HeldLevel; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = usePageSlot(Open);
	const asking = useAsking();
	const children = useMemo(
		() => (level.children ?? []).filter((row) => row.kind === SessionWorkspace.name && loose(row)),
		[level.children],
	);
	const status = useMemo(() => statusOf(children, null, NONE, asking), [children, asking]);
	const rows = model.level(level).sessions.filter((row) => row.kind === "workspace" && loose(row));
	if (rows.length === 0) return null;
	return (
		<SideNavigation.Root aria-label={t("noProject")} data-crew-no-project={open ? "open" : "folded"}>
			<SideNavigation.List className={styles.list}>
				<SideNavigation.Item>
					<button aria-expanded={open} className={styles.line} onClick={() => setOpen(!open)} type="button">
						<span className={styles.lead}>
							<ForumIcon />
						</span>
						<span className={styles.name}>{t("noProject")}</span>
						<span className={styles.end}>
							{rows.length}
							<ChevronRightIcon />
						</span>
						<StatusWords className={styles.status} status={status} />
					</button>
				</SideNavigation.Item>
				{rows.map((row) => (
					<Session key={row.workspace} model={model} open={open} row={row} />
				))}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

/** One session's row; while the line is folded, only the one the main area shows. */
function Session({ row, model, open }: { readonly row: RailRow; readonly model: RailModel; readonly open: boolean }) {
	const shown = model.state.useSelected(row);
	if (!open && !shown) return null;
	return (
		<SideNavigation.Item data-crew-loose={row.workspace} style={NESTED}>
			<RailRowView model={model} row={row} />
		</SideNavigation.Item>
	);
}

/** Below the tree of projects (50), above the Archive (90). */
export const NO_PROJECT: CodingRailSection = {
	slot: "body",
	part: crewPlugin.id("no-project"),
	order: 60,
	component: NoProject,
};
