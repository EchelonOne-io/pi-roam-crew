// The crew in the coding app's sidebar: a project's "Set up Crew…", the crew's own row, and what a
// project's row says of its crew (`rail-status.tsx`).

import { Project } from "@earendil-works/pi-roam/v1/coding";
import { GroupIcon } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, RailAction } from "@earendil-works/pi-roam/v1/web/coding";
import { Crew } from "./contract.ts";
import { messages } from "./messages.ts";
import { crewPlugin } from "./plugin.ts";
import { ProjectLine } from "./rail-status.tsx";
import { askSetUp, askTurnOff } from "./set-up.tsx";

export const SET_UP: RailAction = {
	id: crewPlugin.id("set-up"),
	title: messages.message("setUp"),
	order: 72,
	icon: GroupIcon,
	appliesTo: (row) =>
		row.kind === "workspace" && row.workspaceKind === Project.name && row.presence.kind === "present",
	run: async (row) => {
		if (row.kind === "workspace") askSetUp({ project: row.workspace, name: row.name });
	},
};

const TURN_OFF: RailAction = {
	id: crewPlugin.id("turn-off"),
	title: messages.message("turnOff"),
	order: 72,
	run: async (row) => {
		if (row.kind === "workspace") askTurnOff(row.workspace);
	},
};

export const CREW_ROW: CodingRailRow = { kind: Crew.name, actions: [TURN_OFF] };

/** A project's row says what its crew is doing, folded or not. */
export const PROJECT_ROW: CodingRailRow = { kind: Project.name, line: ProjectLine };
