// The crew's contract, data only: the crew place (`brandon.crew.crew`), which holds a project's lead and its threads,
// and its one fixed thing, the control (`brandon.crew.control`), through which the lead's agent starts, messages and
// reads threads. Who calls is the server's to check (`server.ts`): only the crew's lead may use the methods.

import {
	arr,
	bool,
	type EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ANSWER_ENTRIES_MAX, ControlAnswer, SAID_MAX } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { crewPlugin } from "./plugin.ts";

/** The crew place's own view. */
export const CrewView = crewPlugin.view("crew");
/** The view a project opens with once it has a crew. */
export const ProjectView = crewPlugin.view("project");

/** A project's crew: the place its lead and threads live in, one folded row in the sidebar. */
export const Crew = crewPlugin.workspace("crew", {
	leaf: false,
	make: { atLeast: editor, for: "people" },
	input: obj({}),
});

/** Every crew the reader sees, each under its project (`parent`): what the sidebar finds a project's crew by. */
export const CrewPlaces = crewPlugin.selection("places", { kinds: [Crew], depth: "below", sort: [] });

/** The tool call a request comes from, so a repeated call does its work once. */
const CallId = str({ min: 1, max: 100 });

/** A thread's name: also its session's and, as a slug, its branch's and folder's. */
export const ThreadName = str({ min: 1, max: 60 });

/** How a thread stands. */
export const ThreadState = oneOf("starting", "working", "idle", "failed", "stopped", "not-started", "archived");

/** One thread the lead started. */
export const ThreadInfo = obj({
	thread: union([SessionId, nul()]),
	name: str(),
	state: ThreadState,
	folder: str(),
	branch: union([str(), nul()]),
	error: opt(str()),
});
export type ThreadInfo = Static<typeof ThreadInfo>;

/** A message to a thread. */
export const ThreadMessage = str({ min: 1, max: SAID_MAX - 2_000 });

/** What starts a thread, as the lead gives it. */
export const DISPATCH_FIELDS = {
	name: ThreadName,
	task: ThreadMessage,
	worktree: bool(),
	model: opt(ModelChoice),
};
/** What starts a thread, with the tool call it comes from. */
export const Dispatch = obj({ ...DISPATCH_FIELDS, call: CallId });
export type Dispatch = Static<typeof Dispatch>;

export const CrewControl = crewPlugin.thing("control", {
	version: 1,
	state: {
		/** The lead's session (`null` while it is being made). */
		lead: union([SessionId, nul()]),
		/** The sessions the lead started, which report to it; others moved into the crew don't. */
		threads: arr(SessionId),
		/** What the project opened with before the crew, as JSON (`"null"`: its own view). */
		before: str(),
		project: union([WorkspaceId, nul()]),
	},
	methods: {
		dispatch: method(Dispatch, ThreadInfo),
		tell: method(obj({ thread: SessionId, message: ThreadMessage, call: CallId }), nul()),
		list: method(obj({}), arr(ThreadInfo)),
		answers: method(
			obj({ thread: SessionId, entries: opt(int({ min: 1, max: ANSWER_ENTRIES_MAX })) }),
			ControlAnswer,
		),
		stop: method(obj({ thread: SessionId }), obj({ stopped: bool() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			for: "all",
			gives: ["lead", "threads", "before", "project"],
			atLeast: viewer,
		},
		use: {
			label: messages.message("tickUse"),
			for: "agents",
			gives: ["read", "dispatch", "tell", "list", "answers", "stop"],
			atLeast: viewer,
		},
	},
	input: obj({}),
});
export type CrewControlId = IdOf<typeof CrewControl>;

/** How a thread's run came to an end, as a report says it. */
export const Outcome = oneOf("finished", "failed", "stopped");
export type Outcome = Static<typeof Outcome>;

/** A report as the lead's transcript keeps and draws it. Stored: only optional fields may join it. */
export type ReportData = {
	readonly thread: SessionId;
	readonly name: string;
	readonly outcome: Outcome;
	readonly direct: boolean;
	readonly text: string;
	readonly at: EpochMs;
};
export const Report = crewPlugin.entry<ReportData>("report");
