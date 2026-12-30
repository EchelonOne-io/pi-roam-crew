// The crew's memory (`brandon.crew.memory`), one fixed thing per crew, data only. Two layers: notes, a short text of
// what is true now that the lead keeps and people edit beside it; and entries, which only grow: decisions and milestones
// the lead records, and every task and report, recorded by the server whatever the lead does. Agents read it; only the
// crew's lead writes (`memory-server.ts` checks who calls).

import {
	arr,
	bool,
	EpochMs,
	type IdOf,
	int,
	listOf,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	SessionId,
	type Static,
	str,
	TextReplacement,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { crewPlugin } from "./plugin.ts";

export const MemoryView = crewPlugin.view("memory");

/** The notes' shared text: people type in it while the lead edits it. */
export const NotesText = crewPlugin.text("notes");
/** The longest notes, in UTF-16 units: they are for what is true now, not for everything. */
export const NOTES_MAX = 40_000;

/** What the lead records itself. */
export const RecordKind = oneOf("decision", "milestone", "learned");
/** Every kind of entry: those, and what the server records of a thread. */
export const EntryKind = oneOf("decision", "milestone", "learned", "started", "finished", "failed", "stopped");
export type EntryKind = Static<typeof EntryKind>;

/** Who an entry is from: whose decision it was, or the server's own record. */
export const EntryBy = oneOf("person", "lead", "crew");

export const Entry = obj({
	id: str(),
	kind: EntryKind,
	title: str(),
	body: str(),
	by: EntryBy,
	at: EpochMs,
	thread: union([SessionId, nul()]),
	/** The decision that took its place. */
	replacedBy: union([str(), nul()]),
});
export type Entry = Static<typeof Entry>;

export const RECORD_FIELDS = {
	kind: RecordKind,
	title: str({ min: 1, max: 200 }),
	why: str({ max: 4_000 }),
	by: oneOf("person", "lead"),
	replaces: opt(str({ min: 1, max: 100 })),
};

export const RECALL_FIELDS = {
	query: opt(str({ max: 500 })),
	kind: opt(EntryKind),
	before: opt(str({ min: 1, max: 100 })),
	limit: opt(int({ min: 1, max: 50 })),
};
export const Recalled = obj({ entries: arr(Entry), more: bool() });

export const NOTES_FIELDS = {
	edits: opt(arr(TextReplacement, { max: 50 })),
	append: opt(str({ min: 1, max: NOTES_MAX })),
};

export const CrewMemory = crewPlugin.thing("memory", {
	version: 1,
	state: {
		...NotesText.state,
		/** The decisions in force, the newest first. */
		decisions: listOf(Entry),
		/** The newest entries of every kind. */
		entries: listOf(Entry),
	},
	methods: {
		...NotesText.methods,
		/** What every request of the crew's agents carries: the notes and the decisions in force, bounded. */
		brief: method(obj({}), obj({ text: str() })),
		recall: method(obj(RECALL_FIELDS), Recalled),
		editNotes: method(obj(NOTES_FIELDS), nul()),
		record: method(obj({ ...RECORD_FIELDS, call: str({ min: 1, max: 100 }) }), obj({ id: str() })),
		remove: method(obj({ id: str() }), nul()),
	},
	events: { ...NotesText.events },
	ticks: {
		read: {
			label: messages.message("tickReadMemory"),
			for: "all",
			gives: [...NotesText.reads, "decisions", "entries", "brief", "recall"],
			atLeast: viewer,
		},
		keep: {
			label: messages.message("tickKeepMemory"),
			for: "agents",
			gives: ["read", "editNotes", "record"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEditMemory"),
			for: "people",
			gives: ["read", ...NotesText.writes, "remove"],
			atLeast: participant,
		},
	},
	input: obj({}),
});
export type CrewMemoryId = IdOf<typeof CrewMemory>;
