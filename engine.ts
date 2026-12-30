// The crew's engine on the server, an object of its own that lives as long as the server: which crew has which lead,
// the threads it started, and the reports on their way to it.
//
// Starting a thread is recorded before anything is made, then goes on step by step (`advance`): the worktree, the
// session, the task. A server that stopped in between goes on with the same row at its next start. A session has no
// key a repeated make could name, so a cut-off one is found by its name, which is unique among a crew's sessions.
//
// Reports compare state, never events: every pass reads what the World says of each thread and what was last reported.
// So a restart, a reload of this plugin and a person's own conversation with a thread take the same path. A report is
// stored with what it reports in one commit, then sent under its row's id (a repeated send is placed once), then
// deleted. It is authored by the plugin: a Stop of the lead keeps a plugin's queued messages.

import {
	and,
	arr,
	bool,
	type Ctx,
	contribute,
	eq,
	type FacetHost,
	inArray,
	int,
	invalid,
	json,
	lt,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	reportError,
	SessionId,
	type Static,
	sessionOf,
	str,
	union,
	uuidv7,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type InputAuthor, type Location, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	ANSWER_ENTRIES_MAX,
	ControlAnswer,
	SessionControl,
	type SessionSummary,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { type CrewControlId, Dispatch, type Outcome, Report, type ReportData, ThreadInfo } from "./contract.ts";
import { type CrewMemoryId, Entry, type EntryKind, RECALL_FIELDS, RECORD_FIELDS, Recalled } from "./memory-contract.ts";
import { BRIEF_DECISIONS, matchesEntry } from "./memory-rules.ts";
import { crewPlugin } from "./plugin.ts";
import { reportText, taskText } from "./prompts.ts";
import { DIRECT_MS, type Facts, newsOf, reportBody, SETTLE_MS, slugOf, stirOf } from "./rules.ts";
import { dropWorktree, makeWorktree, planWorktree } from "./worktree.ts";

/** How often the threads' states are compared with what was reported: a read of the server's memory. */
const PASS_MS = 1_000;

/** Who tasks and reports are from. */
const AUTHOR: InputAuthor = { kind: "plugin", plugin: crewPlugin.name, name: "Crew" };

/** One row per crew. `lead` is `""` until it is made; `before` is what the project opened with, as JSON. */
const Crews = crewPlugin.table("crews", {
	version: 1,
	columns: {
		crew: WorkspaceId,
		control: str<CrewControlId | "">(),
		project: WorkspaceId,
		owner: PersonId,
		lead: str<SessionId | "">(),
		before: str(),
	},
	key: ["crew"],
	indexes: { by_control: ["control"] },
});

/** Where a thread works, as stored (no pattern: the wire's schemas check what is written). */
const Place = obj({ machine: str(), folder: str(), branch: str(), root: str(), path: str() });

/**
 * One row per thread the lead started, by its request. `step`: `planned` (recorded, nothing made), `made` (its session
 * is), `sent` (its task is), `failed` (it was never started). `answered`, `ended`: what was last reported (`Reported`).
 */
const Threads = crewPlugin.table("threads", {
	version: 1,
	columns: {
		id: str(),
		crew: WorkspaceId,
		control: str<CrewControlId | "">(),
		name: str(),
		slug: str(),
		task: str(),
		place: json(Place, { version: 1 }),
		model: json(union([ModelChoice, nul()]), { version: 1 }),
		session: str<SessionId | "">(),
		step: str<"planned" | "made" | "sent" | "failed">(),
		error: str(),
		answered: int(),
		ended: int(),
	},
	key: ["id"],
	indexes: { by_crew: ["crew"], by_control: ["control"], by_session: ["session"], by_step: ["step"] },
});
type Thread = Static<typeof ThreadRow>;
const ThreadRow = obj({
	id: str(),
	crew: WorkspaceId,
	control: str<CrewControlId | "">(),
	name: str(),
	slug: str(),
	task: str(),
	place: Place,
	model: union([ModelChoice, nul()]),
	session: str<SessionId | "">(),
	step: str<"planned" | "made" | "sent" | "failed">(),
	error: str(),
	answered: int(),
	ended: int(),
});

/** The reports not yet placed in front of their lead, in the order of their ids. */
const Outbox = crewPlugin.table("outbox", {
	version: 1,
	columns: {
		id: str(),
		crew: WorkspaceId,
		session: SessionId,
		name: str(),
		outcome: str<Outcome>(),
		direct: str<"yes" | "no">(),
		body: str(),
		at: int(),
	},
	key: ["id"],
	indexes: { by_crew: ["crew", "id"], by_session: ["session"] },
});

/** Which crew a memory thing belongs to. */
const Memories = crewPlugin.table("memories", {
	version: 1,
	columns: { crew: WorkspaceId, memory: str<CrewMemoryId>() },
	key: ["crew"],
	indexes: { by_memory: ["memory"] },
});

/**
 * A memory's entries, in the order of their ids (their times). `call`: the tool call one was recorded by, `""` for the
 * server's own; `replacedBy`: `""` while in force.
 */
const Entries = crewPlugin.table("entries", {
	version: 1,
	columns: {
		id: str(),
		memory: str<CrewMemoryId>(),
		kind: str<EntryKind>(),
		title: str(),
		body: str(),
		by: str<Entry["by"]>(),
		at: int(),
		thread: str<SessionId | "">(),
		replacedBy: str(),
		call: str(),
	},
	key: ["id"],
	indexes: {
		by_memory: ["memory", "id"],
		by_force: ["memory", "kind", "replacedBy", "id"],
		by_call: ["memory", "call"],
	},
});
type EntryCells = {
	id: string;
	kind: EntryKind;
	title: string;
	body: string;
	by: Entry["by"];
	at: number;
	thread: SessionId | "";
	replacedBy: string;
};
const entryOf = ({ id, kind, title, body, by, at, thread, replacedBy }: EntryCells): Entry => ({
	id,
	kind,
	title,
	body,
	by,
	at: at as Entry["at"],
	thread: thread === "" ? null : thread,
	replacedBy: replacedBy === "" ? null : replacedBy,
});

/** How much of a task or a report the history keeps; the thread's own chat has all of it. */
const HISTORY_BODY_MAX = 4_000;
/** The newest entries a search looks through. */
const RECALL_SCAN = 20_000;
const OfMemory = obj({ memory: str<CrewMemoryId>() });

/** What a crew's control shows of its row. */
const CrewShown = obj({ lead: str<SessionId | "">(), before: str(), project: WorkspaceId });

export const CrewEngine = crewPlugin.local("engine", {
	version: 1,
	params: {},
	members: {
		crews: queries(CrewShown, { ofControl: obj({ control: str<CrewControlId | "">() }) }),
		threads: queries(obj({ session: str<SessionId | "">() }), {
			ofControl: obj({ control: str<CrewControlId | "">() }),
		}),
		entries: queries(Entry, { all: OfMemory, decisions: OfMemory }),
		memory: method(obj({ crew: WorkspaceId, memory: str<CrewMemoryId>() })),
		forgetMemory: method(OfMemory),
		/** Refuses anyone but the lead of the crew `memory` belongs to. */
		checkLead: method(obj({ memory: str<CrewMemoryId>(), lead: SessionId })),
		inForce: method(OfMemory, Recalled),
		recall: method(obj({ memory: str<CrewMemoryId>(), ...RECALL_FIELDS }), Recalled),
		record: method(
			obj({ memory: str<CrewMemoryId>(), lead: SessionId, ...RECORD_FIELDS, call: str() }),
			obj({ id: str() }),
		),
		removeEntry: method(obj({ memory: str<CrewMemoryId>(), id: str() })),
		/** The crew a control thing belongs to, if `lead` is its lead; refused for anyone else. */
		crewOf: method(obj({ control: str<CrewControlId | "">(), lead: SessionId }), WorkspaceId),
		/** Whether `session` is a crew's lead. */
		isLead: method(obj({ session: str() }), bool()),
		begin: method(obj({ crew: WorkspaceId, project: WorkspaceId, owner: PersonId, before: str() })),
		control: method(obj({ crew: WorkspaceId, control: str<CrewControlId | "">() })),
		/** Makes the crew's lead where it has none; safe to repeat. */
		lead: method(obj({ crew: WorkspaceId })),
		forget: method(obj({ crew: WorkspaceId })),
		sessionGone: method(obj({ session: SessionId })),
		dispatch: method(obj({ crew: WorkspaceId, args: Dispatch }), ThreadInfo),
		tell: method(obj({ crew: WorkspaceId, thread: SessionId, message: str(), call: str() })),
		list: method(obj({ crew: WorkspaceId }), arr(ThreadInfo)),
		answers: method(obj({ crew: WorkspaceId, thread: SessionId, entries: int() }), ControlAnswer),
		stop: method(obj({ crew: WorkspaceId, thread: SessionId }), obj({ stopped: bool() })),
	},
});

type Root = Ctx<PiRoamPrincipal>;

/** Serves the engine on `host`, live from the server's start. */
export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CrewEngine, (_params, self) => {
		const crews = self.table(Crews);
		const threads = self.table(Threads);
		const outbox = self.table(Outbox);
		const memories = self.table(Memories);
		const entries = self.table(Entries);
		const runtime = self.registry(ServerRuntime);
		const asServer = <T>(fn: (root: Root) => Promise<T>, ctx: Root): Promise<T> => runtime.value.host.root(fn, ctx);

		const inForceOf = (memory: CrewMemoryId) =>
			query(Entries)
				.where((row) => and(eq(row.memory, memory), eq(row.kind, "decision"), eq(row.replacedBy, "")))
				.orderBy((row) => row.id, "desc");
		const checkLead = async (memory: CrewMemoryId, lead: SessionId, ctx: Root): Promise<null> => {
			const crew = await self.tx(async (tx) => {
				const [found] = (
					await tx.page(
						memories,
						query(Memories).where((row) => eq(row.memory, memory)),
						1,
					)
				).items;
				return found === undefined ? undefined : tx.get(crews, { crew: found.crew });
			}, ctx);
			if (crew === undefined || crew.lead !== lead)
				throw invalid("args", "crew: only the crew's lead writes its memory");
			return null;
		};

		/** Threads being started now, by row: a pass and a call never work on one at once. */
		const starting = new Map<string, Promise<Thread>>();
		/** Since when each thread shows what it shows, and how long it must rest. Lost at a restart: it rests anew. */
		const quiet = new Map<SessionId, { stir: string; since: number; rest: number }>();

		/** The threads the last pass saw working: one put away since never finishes, and its lead is told so. */
		const working = new Map<SessionId, Thread>();

		const crewRow = async (crew: WorkspaceId, ctx: Root) => {
			const row = await self.tx((tx) => tx.get(crews, { crew }), ctx);
			if (row === undefined) throw invalid("args", "crew: this crew is gone");
			return row;
		};
		const threadsOf = (crew: WorkspaceId, ctx: Root): Promise<readonly Thread[]> =>
			self.tx(
				async (tx) =>
					(
						await tx.page(
							threads,
							query(Threads).where((row) => eq(row.crew, crew)),
							1_000,
						)
					).items,
				ctx,
			);
		const threadRow = async (crew: WorkspaceId, session: SessionId, ctx: Root): Promise<Thread> => {
			const row = (await threadsOf(crew, ctx)).find((each) => each.session === session);
			if (row === undefined) throw invalid("args", `crew: ${session} is no thread you started`);
			return row;
		};
		const setThread = (id: string, patch: Partial<Omit<Thread, "id">>, ctx: Root) =>
			self.tx(async (tx) => {
				tx.update(threads, { id }, patch);
				return null;
			}, ctx);

		/** The live sessions right in `crew`, by name. */
		const sessionsIn = async (crew: WorkspaceId, root: Root): Promise<Map<string, SessionId>> => {
			const place = await root.get(Workspace, { workspace: crew });
			try {
				const listed = await place.children.watch(root);
				const rows = listed.value.rows;
				await listed.stop();
				return new Map(
					rows
						.filter((row) => row.kind === SessionWorkspace.name)
						.map((row) => [row.name, sessionOf(row.workspace)]),
				);
			} finally {
				place.release();
			}
		};

		/** What the World says of `sessions` now; one archived or gone is left out. */
		const factsOf = async (sessions: readonly SessionId[], ctx: Root): Promise<Map<SessionId, Facts>> => {
			if (sessions.length === 0) return new Map();
			const found = await (await ctx.get(Things, {})).factsOf({ rows: [...sessions] }, ctx);
			return new Map(
				found.flatMap(({ row, touchedAt, summary }) =>
					// The World checks a session's summary against its kind's.
					summary === null ? [] : [[row as SessionId, { touchedAt, summary: summary as SessionSummary }] as const],
				),
			);
		};

		/** Whether `session` is there, neither archived nor gone; one that never ran is, with nothing to say yet. */
		const lives = async (session: SessionId, ctx: Root): Promise<boolean> =>
			(await (await ctx.get(Things, {})).factsOf({ rows: [session] }, ctx)).length > 0;

		/** Takes `row` through its steps up to `sent`; a definite failure is recorded and thrown. */
		const advance = (row: Thread, resumed: boolean, ctx: Root): Promise<Thread> => {
			const under = starting.get(row.id);
			if (under !== undefined) return under;
			const run = asServer((root) => start(row, resumed, root), ctx).finally(() => starting.delete(row.id));
			starting.set(row.id, run);
			return run;
		};
		const start = async (row: Thread, resumed: boolean, root: Root): Promise<Thread> => {
			let { session } = row;
			if (row.step === "planned") {
				const { owner } = await crewRow(row.crew, root);
				const { place } = row;
				if (resumed) session = (await sessionsIn(row.crew, root)).get(row.name) ?? "";
				if (session === "") {
					try {
						if (place.branch !== "") await makeWorktree(place);
						const made = await makeWorkspace(
							await root.get(Things, {}),
							SessionWorkspace,
							{
								workspace: row.crew,
								name: row.name,
								// Always a folder: with none, a machine the maker may not use gives a scratch folder silently.
								input: {
									location: {
										kind: "folder",
										location: { machine: place.machine, folder: place.folder } as Location,
									},
									...(row.model === null ? {} : { model: row.model }),
								},
								// Made for the person who set the crew up, so Pi checks their use of the machine.
								by: { kind: "person", person: owner },
							},
							root,
						);
						session = sessionOf(made.workspace);
					} catch (error) {
						// Not decided (the server closes, a deadline): the row stays, and the next start goes on with it.
						if (over(root)) throw error;
						const why = error instanceof Error ? error.message : String(error);
						await setThread(row.id, { step: "failed", error: why }, root);
						if (place.branch !== "")
							await dropWorktree(place).catch((left) =>
								reportError(`crew: the worktree ${place.path} was left behind`, left, root),
							);
						throw invalid("args", `crew: the thread was not started: ${why}`);
					}
				}
				const thread = session as SessionId;
				await self.tx(async (tx) => {
					// With the step, so a start cut off and gone on with is in the history once.
					const memory = await tx.get(memories, { crew: row.crew });
					if (memory !== undefined)
						tx.put(entries, historyOf(memory.memory, "started", row.name, row.task, thread, Date.now()));
					tx.update(threads, { id: row.id }, { step: "made", session: thread });
					return null;
				}, root);
			}
			const branch = row.place.branch === "" ? null : row.place.branch;
			const control = await root.get(SessionControl, { session: session as SessionId });
			await control.send({ text: taskText(row.task, branch), author: AUTHOR, requestId: `task:${row.id}` }, root);
			await setThread(row.id, { step: "sent" }, root);
			return { ...row, session, step: "sent" };
		};

		/** One look at every thread: what is due goes to the outbox, what is in it to the leads. */
		const pass = async (ctx: Root): Promise<void> => {
			const sent = await self.tx(
				async (tx) =>
					(
						await tx.page(
							threads,
							query(Threads).where((row) => eq(row.step, "sent")),
							10_000,
						)
					).items,
				ctx,
			);
			const facts = await factsOf(
				sent.map(({ session }) => session as SessionId),
				ctx,
			);
			const now = Date.now();
			for (const row of sent) {
				const session = row.session as SessionId;
				const shown = facts.get(session);
				if (shown === undefined) {
					quiet.delete(session);
					if (working.delete(session)) await putAway(row, ctx);
					continue;
				}
				if (shown.summary.busy > 0) working.set(session, row);
				else working.delete(session);
				const outcome = newsOf(shown, row);
				if (outcome === undefined) {
					quiet.delete(session);
					continue;
				}
				const stir = stirOf(shown);
				let rested = quiet.get(session);
				if (rested?.stir !== stir) {
					rested = { stir, since: now, rest: SETTLE_MS };
					quiet.set(session, rested);
				}
				if (now - rested.since < rested.rest) continue;
				try {
					const wait = await asServer((root) => post(row, outcome, shown, rested.rest, root), ctx);
					if (wait === undefined) quiet.delete(session);
					else rested.rest = wait;
				} catch (error) {
					if (over(ctx)) return;
					// Its worker can't be read now: looked at again after a while.
					rested.rest = now - rested.since + 30_000;
					reportError(`crew: thread ${session} could not be read`, error, ctx);
				}
			}
			await deliver(ctx);
		};

		/** Stores thread `row`'s news for its lead; answers how long it must rest instead, where a person wrote to it. */
		const post = async (
			row: Thread,
			outcome: Outcome,
			shown: Facts,
			rested: number,
			root: Root,
		): Promise<number | undefined> => {
			const session = row.session as SessionId;
			const control = await root.get(SessionControl, { session });
			const { state, answers } = await control.answer({ entries: ANSWER_ENTRIES_MAX }, root);
			// It went on meanwhile: the next pass sees it working.
			if (state === "working") return SETTLE_MS;
			const fresh = answers.filter(({ at }) => at > row.answered);
			const direct = fresh.at(-1)?.author?.kind === "person";
			if (direct && rested < DIRECT_MS) return DIRECT_MS;
			const body = reportBody(
				fresh.map(({ text }) => text),
				outcome,
				shown.summary.reason,
			);
			await self.tx(async (tx) => {
				const memory = await tx.get(memories, { crew: row.crew });
				if (memory !== undefined)
					tx.put(entries, historyOf(memory.memory, outcome, row.name, body, session, shown.touchedAt));
				tx.put(outbox, {
					id: uuidv7(),
					crew: row.crew,
					session,
					name: row.name,
					outcome,
					direct: direct ? "yes" : "no",
					body,
					at: shown.touchedAt,
				});
				tx.update(
					threads,
					{ id: row.id },
					{
						answered: Math.max(shown.summary.answeredAt, fresh.at(-1)?.at ?? 0),
						ended: outcome === "finished" ? row.ended : shown.touchedAt,
					},
				);
				return null;
			}, root);
			return undefined;
		};

		/** Tells the lead that thread `row` was archived or deleted before it was done. */
		const putAway = (row: Thread, ctx: Root): Promise<null> =>
			self.tx(async (tx) => {
				const session = row.session as SessionId;
				const body =
					"It was archived or deleted while it worked, so it didn't finish. If it is restored and goes on, it reports again.";
				const at = Date.now();
				const memory = await tx.get(memories, { crew: row.crew });
				if (memory !== undefined) tx.put(entries, historyOf(memory.memory, "stopped", row.name, body, session, at));
				const { crew, name } = row;
				tx.put(outbox, { id: uuidv7(), crew, session, name, outcome: "stopped", direct: "no", body, at });
				return null;
			}, ctx);

		/** Puts the outbox's reports in front of their leads, oldest first; a lead archived or away keeps its own. */
		const deliver = async (ctx: Root): Promise<void> => {
			const waiting = await self.tx(async (tx) => (await tx.page(outbox, query(Outbox), 1_000)).items, ctx);
			const held = new Set<WorkspaceId>();
			for (const row of waiting) {
				if (held.has(row.crew)) continue;
				try {
					const crew = await self.tx((tx) => tx.get(crews, { crew: row.crew }), ctx);
					const lead = crew?.lead;
					if (lead === undefined || lead === "" || !(await lives(lead, ctx))) {
						held.add(row.crew);
						continue;
					}
					const direct = row.direct === "yes";
					const report = { thread: row.session, name: row.name, outcome: row.outcome, direct };
					const data: ReportData = { ...report, text: row.body, at: row.at as ReportData["at"] };
					await asServer(
						async (root) =>
							(await root.get(SessionControl, { session: lead })).send(
								{
									text: reportText(report, row.body),
									author: AUTHOR,
									entry: { kind: Report.kind, data },
									requestId: `report:${row.id}`,
									whenBusy: "steer",
								},
								root,
							),
						ctx,
					);
					await self.tx(async (tx) => {
						tx.delete(outbox, { id: row.id });
						return null;
					}, ctx);
				} catch (error) {
					if (over(ctx)) return;
					held.add(row.crew);
					reportError(`crew: a report for crew ${row.crew} waits`, error, ctx);
				}
			}
		};

		self.onLive(async (ctx) => {
			const left = await self.tx(
				async (tx) =>
					(
						await tx.page(
							threads,
							query(Threads).where((row) => inArray(row.step, ["planned", "made"])),
							1_000,
						)
					).items,
				ctx,
			);
			for (const row of left)
				void advance(row, true, ctx).catch((error) => {
					if (!over(ctx)) reportError(`crew: thread ${row.name} did not start`, error, ctx);
				});
			while (!over(ctx)) {
				try {
					await pass(ctx);
				} catch (error) {
					if (over(ctx)) return;
					reportError("crew: a look at the threads failed", error, ctx);
				}
				await rest(PASS_MS, ctx.abortSignal);
			}
		});

		const infoOf = (row: Thread, shown: Facts | undefined): ThreadInfo => {
			const run = shown?.summary.run;
			return {
				thread: row.session === "" ? null : row.session,
				name: row.name,
				state:
					row.step === "failed"
						? "not-started"
						: row.step !== "sent"
							? "starting"
							: shown === undefined
								? "archived"
								: shown.summary.busy > 0 || run === "busy"
									? "working"
									: run === "failed" || run === "stopped"
										? run
										: "idle",
				folder: row.place.folder,
				branch: row.place.branch === "" ? null : row.place.branch,
				...(row.error === "" ? {} : { error: row.error }),
			};
		};

		return {
			crews: self.queries(
				crews,
				{ map: ({ lead, before, project }) => ({ lead, before, project }) },
				{ ofControl: ({ control }) => query(Crews).where((row) => eq(row.control, control)) },
			),
			threads: self.queries(
				threads,
				{ map: ({ session }) => ({ session }), reads: ["session"] },
				{ ofControl: ({ control }) => query(Threads).where((row) => eq(row.control, control)) },
			),
			entries: self.queries(
				entries,
				{ map: entryOf },
				{
					all: ({ memory }) =>
						query(Entries)
							.where((row) => eq(row.memory, memory))
							.orderBy((row) => row.id, "desc"),
					decisions: ({ memory }) => inForceOf(memory),
				},
			),
			memory: ({ crew, memory }, ctx) =>
				self.tx(async (tx) => {
					tx.put(memories, { crew, memory });
					return null;
				}, ctx),
			forgetMemory: ({ memory }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(memories, (row) => eq(row.memory, memory));
					tx.deleteWhere(entries, (row) => eq(row.memory, memory));
					return null;
				}, ctx),
			checkLead: ({ memory, lead }, ctx) => checkLead(memory, lead, ctx),
			inForce: async ({ memory }, ctx) => {
				const page = await self.tx((tx) => tx.page(entries, inForceOf(memory), BRIEF_DECISIONS + 1), ctx);
				return {
					entries: page.items.slice(0, BRIEF_DECISIONS).map(entryOf),
					more: page.items.length > BRIEF_DECISIONS,
				};
			},
			recall: async ({ memory, query: words, kind, before, limit = 20 }, ctx) => {
				const found = await self.tx(
					(tx) =>
						tx.page(
							entries,
							query(Entries)
								.where((row) =>
									before === undefined
										? eq(row.memory, memory)
										: and(eq(row.memory, memory), lt(row.id, before)),
								)
								.orderBy((row) => row.id, "desc"),
							RECALL_SCAN,
						),
					ctx,
				);
				const asked = words?.trim() ?? "";
				const hits = found.items.filter(
					(row) => (kind === undefined || row.kind === kind) && (asked === "" || matchesEntry(row, asked)),
				);
				return { entries: hits.slice(0, limit).map(entryOf), more: hits.length > limit };
			},
			record: async ({ memory, lead, kind, title, why, by, replaces, call }, ctx) => {
				await checkLead(memory, lead, ctx);
				return self.tx(async (tx) => {
					const known = await tx.page(
						entries,
						query(Entries).where((row) => and(eq(row.memory, memory), eq(row.call, call))),
						1,
					);
					if (known.items[0] !== undefined) return { id: known.items[0].id };
					const id = uuidv7();
					if (replaces !== undefined) {
						const old = await tx.get(entries, { id: replaces });
						if (old === undefined || old.memory !== memory || old.kind !== kind)
							throw invalid("args", `crew: there is no ${kind} ${replaces} to replace`);
						if (old.replacedBy !== "")
							throw invalid("args", `crew: ${replaces} was replaced by ${old.replacedBy} already`);
						tx.update(entries, { id: replaces }, { replacedBy: id });
					}
					tx.put(entries, {
						id,
						memory,
						kind,
						title: title.trim(),
						body: why.trim(),
						by,
						at: Date.now(),
						thread: "",
						replacedBy: "",
						call,
					});
					return { id };
				}, ctx);
			},
			removeEntry: ({ memory, id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(entries, { id });
					if (row === undefined || row.memory !== memory) return null;
					// What it replaced is in force again.
					for (const old of (
						await tx.page(
							entries,
							query(Entries).where((each) => and(eq(each.memory, memory), eq(each.replacedBy, id))),
							100,
						)
					).items)
						tx.update(entries, { id: old.id }, { replacedBy: "" });
					tx.delete(entries, { id });
					return null;
				}, ctx),
			crewOf: async ({ control, lead }, ctx) => {
				const row = await self.tx(
					async (tx) =>
						(
							await tx.page(
								crews,
								query(Crews).where((each) => eq(each.control, control)),
								1,
							)
						).items[0],
					ctx,
				);
				if (row === undefined || row.lead !== lead)
					throw invalid("args", "crew: only the crew's lead starts and messages threads");
				return row.crew;
			},
			isLead: async ({ session }, ctx) => {
				const { items } = await self.tx((tx) => tx.page(crews, query(Crews), 10_000), ctx);
				return items.some(({ lead }) => lead === session);
			},
			begin: ({ crew, project, owner, before }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(crews, { crew });
					tx.put(crews, { crew, project, owner, before, control: known?.control ?? "", lead: known?.lead ?? "" });
					return null;
				}, ctx),
			control: ({ crew, control }, ctx) =>
				self.tx(async (tx) => {
					tx.update(crews, { crew }, { control });
					return null;
				}, ctx),
			lead: ({ crew }, ctx) =>
				asServer(async (root) => {
					const row = await crewRow(crew, root);
					if (row.lead !== "") return null;
					// A try cut off after its make left the session here: a new crew holds no other.
					let lead = [...(await sessionsIn(crew, root)).values()][0];
					if (lead === undefined) {
						const { location } = await nearestDefaults(crew, root);
						const made = await makeWorkspace(
							await root.get(Things, {}),
							SessionWorkspace,
							{
								workspace: crew,
								name: "Lead",
								input: location === null ? {} : { location },
								by: { kind: "person", person: row.owner },
							},
							root,
						);
						lead = sessionOf(made.workspace);
					}
					const found = lead;
					return self.tx(async (tx) => {
						tx.update(crews, { crew }, { lead: found });
						return null;
					}, root);
				}, ctx),
			forget: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(crews, { crew });
					tx.deleteWhere(threads, (row) => eq(row.crew, crew));
					tx.deleteWhere(outbox, (row) => eq(row.crew, crew));
					return null;
				}, ctx),
			sessionGone: async ({ session }, ctx) => {
				const row = working.get(session);
				// Whichever comes first, this or a pass, tells the lead: `delete` answers one of them.
				if (row !== undefined && working.delete(session)) await putAway(row, ctx);
				return self.tx(async (tx) => {
					tx.deleteWhere(threads, (each) => eq(each.session, session));
					return null;
				}, ctx);
			},
			dispatch: async ({ crew, args }, ctx) => {
				const { lead, control } = await crewRow(crew, ctx);
				const id = `${lead}:${args.call}`;
				const known = await self.tx((tx) => tx.get(threads, { id }), ctx);
				if (known !== undefined) {
					if (known.step === "failed") throw invalid("args", `crew: the thread was not started: ${known.error}`);
					return infoOf(known.step === "sent" ? known : await advance(known, true, ctx), undefined);
				}
				const name = args.name.trim();
				const slug = slugOf(name);
				if (slug === "") throw invalid("args", "crew: name the thread with letters or digits");
				const place = await asServer(async (root) => {
					const { location } = await nearestDefaults(crew, root);
					if (location?.kind !== "folder")
						throw invalid("args", "crew: the project has no folder: set one in its Session defaults");
					const { machine, folder } = location.location;
					const taken = await sessionsIn(crew, root);
					if ([...taken.keys()].some((each) => slugOf(each) === slug))
						throw invalid("args", `crew: a session named ${name} is in the crew already: pick another name`);
					if (!args.worktree) return { machine, folder, branch: "", root: "", path: "" };
					const device = (await root.get(OneThing, { kind: ThisDevice.name })).thing.value;
					if (machine !== device)
						throw invalid("args", "crew: worktrees are made on this device only: use worktree: false");
					try {
						return { machine, ...(await planWorktree(folder, slug)) };
					} catch (error) {
						throw invalid("args", `crew: ${(error as Error).message}`);
					}
				}, ctx);
				const row: Thread = {
					id,
					crew,
					control,
					name,
					slug,
					task: args.task,
					place,
					model: args.model ?? null,
					session: "",
					step: "planned",
					error: "",
					answered: 0,
					ended: 0,
				};
				await self.tx(async (tx) => {
					// Two starts at once with one name: the second is refused here, in one commit with the first's row.
					const same = await tx.page(
						threads,
						query(Threads).where((each) => and(eq(each.crew, crew), inArray(each.step, ["planned", "made"]))),
						1_000,
					);
					if (same.items.some((each) => each.slug === slug))
						throw invalid("args", `crew: a thread named ${name} is being started already`);
					tx.put(threads, row);
					return null;
				}, ctx);
				return { ...infoOf(await advance(row, false, ctx), undefined), state: "working" as const };
			},
			tell: async ({ crew, thread, message, call }, ctx) => {
				await threadRow(crew, thread, ctx);
				return asServer(
					async (root) =>
						(await root.get(SessionControl, { session: thread })).send(
							{
								text: `Message from the crew's lead:\n\n${message}`,
								author: AUTHOR,
								requestId: `tell:${call}`,
								whenBusy: "steer",
							},
							root,
						),
					ctx,
				);
			},
			list: async ({ crew }, ctx) => {
				const rows = await threadsOf(crew, ctx);
				const facts = await factsOf(
					rows.flatMap(({ session }) => (session === "" ? [] : [session])),
					ctx,
				);
				return rows.map((row) => infoOf(row, row.session === "" ? undefined : facts.get(row.session)));
			},
			answers: async ({ crew, thread, entries }, ctx) => {
				await threadRow(crew, thread, ctx);
				return asServer(
					async (root) => (await root.get(SessionControl, { session: thread })).answer({ entries }, root),
					ctx,
				);
			},
			stop: async ({ crew, thread }, ctx) => {
				await threadRow(crew, thread, ctx);
				return asServer(async (root) => (await root.get(SessionControl, { session: thread })).stop({}, root), ctx);
			},
		};
	});
	// Held for the server's life, so its passes run with no page or agent there.
	contribute(host, crewPlugin.id("engine-held"), (self) => {
		self.get(CrewEngine, {});
		return {};
	});
}

/** The server's own entry of what thread `name` came to. */
function historyOf(
	memory: CrewMemoryId,
	kind: "started" | Outcome,
	name: string,
	body: string,
	thread: SessionId,
	at: number,
) {
	const kept =
		body.length > HISTORY_BODY_MAX ? `${body.slice(0, HISTORY_BODY_MAX)}\n\n[Cut. The thread has the rest.]` : body;
	const entry = { memory, kind, title: name, body: kept, thread, at };
	return { ...entry, id: uuidv7(), by: "crew" as const, replacedBy: "", call: "" };
}

/** Whether `ctx` ended: the server closes, or the plugin reloads. */
const over = (ctx: Root): boolean => ctx.abortSignal?.aborted === true;

/** Resolves after `ms`, or at once as `signal` aborts. */
function rest(ms: number, signal: AbortSignal | undefined): Promise<void> {
	return new Promise((resolve) => {
		const done = () => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", done);
			resolve();
		};
		const timer = setTimeout(done, ms);
		signal?.addEventListener("abort", done, { once: true });
	});
}
