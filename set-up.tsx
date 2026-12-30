// Setting a crew up: the question (from a project's menu in the sidebar, or the project's own view), and what a yes
// does as the person: makes the crew place in the project, then opens the project on it. The server makes the lead.

import { Button } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConfirmSheet, useLinks, useMessages, useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { Crew, CrewControl, ProjectView } from "./contract.ts";
import styles from "./crew.module.css";
import { messages } from "./messages.ts";

type Asked = { readonly project: WorkspaceId; readonly name: string };
type Question = ({ readonly kind: "set-up" } & Asked) | { readonly kind: "turn-off"; readonly crew: WorkspaceId };

/** Asks from outside React (a menu item's `run`); set while the page's one host is mounted. */
let ask: ((question: Question) => void) | undefined;
export const askSetUp = (asked: Asked): void => ask?.({ kind: "set-up", ...asked });
export const askTurnOff = (crew: WorkspaceId): void => ask?.({ kind: "turn-off", crew });

/** The page's one question about a crew. */
export function SetUpHost() {
	const [asked, setAsked] = useState<Question>();
	useEffect(() => {
		ask = setAsked;
		return () => {
			ask = undefined;
		};
	}, []);
	if (asked === undefined) return null;
	const close = () => setAsked(undefined);
	return asked.kind === "set-up" ? (
		<SetUpSheet asked={asked} onClose={close} />
	) : (
		<TurnOffSheet crew={asked.crew} onClose={close} />
	);
}

const CHILDREN = ["children"] as const;

function SetUpSheet({ asked: { project, name }, onClose }: { readonly asked: Asked; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useWorkspace(project, CHILDREN);
	if (hold.kind !== "ready") return null;
	const { make, rename } = hold.held.can;
	const exists = hold.held.data.children.rows.some((row) => row.kind === Crew.name);
	return (
		<ConfirmSheet
			act={t("setUpAct")}
			danger={false}
			data={{ "data-crew-set-up": project }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				// A project has one crew: with one there already, only the view is set again.
				if (!exists) await make?.makeWorkspace({ kind: Crew.name, name: `${name} crew`, input: {} }, ctx);
				await rename?.setOpensWith({ opensWith: { kind: "view", view: ProjectView } }, ctx);
				links.open({ kind: "workspace", workspace: project });
			}}
			text={t("setUpText")}
			title={t("setUpTitle", name)}
		/>
	);
}

const BEFORE = ["before", "project"] as const;
const INFO = ["info"] as const;

/** Gives the project back what it opened with before the crew, unless someone chose another since. */
function TurnOffSheet({ crew, onClose }: { readonly crew: WorkspaceId; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const controls = useThings(crew, { kind: CrewControl, from: "here" });
	const control = controls.kind === "ready" ? controls.rows[0] : undefined;
	const thing = useThing(CrewControl, crew, control === undefined ? undefined : idOf(CrewControl, control), BEFORE);
	const data = thing.kind === "ready" ? thing.held.data : undefined;
	const project = useWorkspace(data?.project ?? undefined, INFO);
	if (data === undefined || project.kind !== "ready") return null;
	const { info } = project.held.data;
	const ours = info.opensWith?.kind === "view" && info.opensWith.view === ProjectView;
	return (
		<ConfirmSheet
			act={t("turnOffAct")}
			danger={false}
			data={{ "data-crew-turn-off": crew }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				if (ours) await project.held.can.rename?.setOpensWith({ opensWith: JSON.parse(data.before) }, ctx);
			}}
			text={t("turnOffText")}
			title={t("turnOffTitle")}
		/>
	);
}

/** The project's view while it has no crew. */
export function SetUpCard({ project }: { readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(project, INFO);
	if (hold.kind !== "ready") return null;
	const { name } = hold.held.data.info;
	return (
		<div className={styles.card} data-crew-none="">
			<p>{t("notSetUp")}</p>
			<Button onClick={() => askSetUp({ project, name })}>{t("setUp")}</Button>
		</div>
	);
}
