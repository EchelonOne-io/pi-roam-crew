// The crew on a real server with real workers and a scripted model: setting one up makes its lead; the lead's tool
// starts a thread in a worktree of its own; the thread's answer reaches the lead once, also over a restart; nobody but
// the lead dispatches.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Crew } from "../contract.ts";
import { CrewEngine } from "../engine.ts";
import { CrewMemory } from "../memory-contract.ts";
import { pluginCopy, unexpected } from "./source.ts";

let source: string;
let t: TestServer;
let top: string;
let repo: string;
let owner: PagePerson;
let project: WorkspaceId;
let crew: WorkspaceId;
let lead: SessionId;

const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
const engine = <T>(fn: (e: Awaited<ReturnType<typeof engineOf>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
	asServer(async (ctx) => fn(await engineOf(ctx), ctx));
const engineOf = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(CrewEngine, {});

/** Asks `probe` again until it answers something. */
async function eventually<T>(what: string, probe: () => Promise<T | undefined | false>, ms = 60_000): Promise<T> {
	const end = Date.now() + ms;
	for (;;) {
		const found = await probe();
		if (found !== undefined && found !== false) return found;
		if (Date.now() > end) throw new Error(`never: ${what}`);
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
}

const sessionsIn = (place: WorkspaceId) =>
	asServer(async (ctx) => {
		const ref = await ctx.get(Workspace, { workspace: place });
		const { rows } = await until(ref.children, () => true, ctx);
		return rows.filter((row) => row.kind === SessionWorkspace.name);
	});

/** The inputs session `session` got from the crew, as its model reads them. */
const inputsOf = async (session: SessionId): Promise<string[]> =>
	(await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
		const { items } = await withTicks(feed, "read")!.entries({ limit: 100, order: "ascending" }, ctx);
		return items.map((item) => JSON.stringify(item)).filter((text) => text.includes('"brandon.crew"'));
	}, context);

async function setUp(script: readonly string[]): Promise<void> {
	top = await realpath(await mkdtemp(join(tmpdir(), "crew-")));
	repo = join(top, "shop");
	await mkdir(repo);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@example.com");
	git("config", "user.name", "T");
	await writeFile(join(repo, "a.txt"), "a");
	git("add", ".");
	git("commit", "-qm", "first");
	source = await pluginCopy(8_000);
	t = await testServer({ plugins: [source, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const by = { kind: "person", person: owner.person } as const;
	project = await asServer(
		async (ctx) =>
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					Project,
					{ workspace: pi, name: "shop", input: { folder: ids.folder(repo), model }, by },
					ctx,
				)
			).workspace,
	);
	// As the page does it: the person makes the crew themselves.
	crew = await (await t.client(owner, context)).root(async (ctx) => {
		const make = withTicks(await ctx.get(Workspace, { workspace: project }), "make")!;
		return (await make.makeWorkspace({ kind: Crew.name, name: "shop crew", input: {} }, ctx)).workspace;
	}, context);
	lead = await eventually("the lead", async () => {
		const [row] = await sessionsIn(crew);
		return row === undefined ? undefined : (row.workspace as unknown as SessionId);
	});
}

const DISPATCH = callAnswer("codemode", {
	code:
		"return await tools.brandon__crew__control__dispatch(" +
		'{ name: "Fix checkout", task: "Fix the double charge.", worktree: true });',
});

// Each session's model answers with the script from its start, the lead's and the threads' alike.
const PLAIN = ["All done."];
afterEach(async () => {
	await t?.close(context);
	for (const each of [top, source]) await rm(each, { recursive: true, force: true });
});

const dispatch = (name: string, call: string, worktree = false) =>
	engine((e, ctx) => e.dispatch({ crew, args: { name, task: "Look around.", worktree, call } }, ctx));

it("starts a thread from the lead's own tool, in a worktree, and brings its answer back once", async () => {
	await setUp([DISPATCH, "All done."]);
	await (await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: lead, conversation: ROOT_MAIN });
		await withTicks(feed, "send")!.submit({ parts: ["Fix it."], whenBusy: "steer", requestId: "one" }, ctx);
	}, context);
	const thread = await eventually("the thread", async () =>
		(await sessionsIn(crew)).find((row) => row.name === "Fix checkout"),
	);
	assert.ok(existsSync(join(top, "shop_worktrees", "fix-checkout", "a.txt")));
	const task = await eventually("its task", async () => (await inputsOf(thread.workspace as never))[0]);
	assert.match(task, /Fix the double charge/);
	assert.match(task, /crew\/fix-checkout/);
	const reports = () => inputsOf(lead);
	await eventually("the report", async () => (await reports()).length > 0);
	assert.match((await reports())[0]!, /All done\./);
	await new Promise((resolve) => setTimeout(resolve, 6_000));
	assert.equal((await reports()).length, 1, "reported once");
	assert.deepEqual(unexpected(t.errors), []);
});

it("does one call's work once, refuses a taken name, and keeps a thread's report over a restart", async () => {
	await setUp(PLAIN);
	const first = await dispatch("Audit", "c1");
	const again = await dispatch("Audit", "c1");
	assert.equal(first.thread, again.thread);
	await assert.rejects(dispatch("audit!", "c2"), /pick another name/);
	// Down before the thread has rested long enough to be reported.
	t = await t.restart(context);
	await eventually("the report", async () => (await inputsOf(lead)).length > 0);
	await new Promise((resolve) => setTimeout(resolve, 6_000));
	assert.equal((await inputsOf(lead)).length, 1, "reported once");
	assert.equal((await sessionsIn(crew)).length, 2, "the lead and one thread");
});

it("lets nobody but the lead through, and says why a start failed", async () => {
	await setUp(PLAIN);
	const { thread } = await dispatch("Audit", "c1");
	await assert.rejects(
		engine((e, ctx) => e.crewOf({ control: "" as never, lead: thread! }, ctx)),
		/only the crew's lead/,
	);
	await assert.rejects(
		engine((e, ctx) => e.tell({ crew, thread: lead, message: "x", call: "c9" }, ctx)),
		/no thread you started/,
	);
	const unread = await asServer(async (ctx) =>
		(await ctx.get(SessionControl, { session: thread! })).answer({ entries: 100 }, ctx),
	);
	assert.ok(unread.state === "idle" || unread.state === "working");
});

it("makes one thread with one task wherever a stop of the server cuts its start", async () => {
	await setUp(PLAIN);
	for (const [n, delay] of [0, 15, 40, 80, 150, 300].entries()) {
		const name = `Cut ${n}`;
		// Its answer may be lost with the server: the row decides.
		const started = dispatch(name, `cut-${n}`, true).catch(() => undefined);
		await new Promise((resolve) => setTimeout(resolve, delay));
		t = await t.restart(context);
		await started;
		// The lead's call runs again, as its worker's would.
		const { thread } = await dispatch(name, `cut-${n}`, true);
		assert.ok(thread);
		await eventually("its task", async () => (await inputsOf(thread)).length > 0);
		assert.equal((await sessionsIn(crew)).filter((row) => row.name === name).length, 1, `${name}: one session`);
		assert.equal((await inputsOf(thread)).length, 1, `${name}: one task`);
	}
});

it("finds the session of a start cut off between its make and the saving of its id", async () => {
	await setUp(PLAIN);
	const { thread } = await dispatch("Orphan", "o1");
	await eventually("its task", async () => (await inputsOf(thread!)).length > 0);
	const { dataDir } = t;
	await t.stop(context);
	// The row as that crash leaves it: recorded, its session there but not named.
	assert.equal(forgetSession(dataDir, "Orphan"), 1, "the row was edited");
	t = await testServer({ plugins: [source, TEST_MODEL_PROVIDER], dataDir }, context);
	const again = await eventually("the thread's row", async () => {
		const [row] = await engine((e, ctx) => e.list({ crew }, ctx));
		return row?.thread === thread ? row : undefined;
	});
	assert.notEqual(again.state, "not-started");
	assert.equal((await sessionsIn(crew)).filter((row) => row.name === "Orphan").length, 1);
	assert.equal((await inputsOf(thread!)).length, 1, "its task came once");
});

/** Sets thread `name`'s stored row back to before its session's id was saved; answers how many rows it changed. */
function forgetSession(dataDir: string, name: string): number {
	let changed = 0;
	for (const file of readdirSync(dataDir, { recursive: true, encoding: "utf8" })) {
		if (!/\.(db|sqlite|sqlite3)$/.test(file)) continue;
		const db = new DatabaseSync(join(dataDir, file));
		try {
			const table = db
				.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%crew%threads%'")
				.get() as { name: string } | undefined;
			if (table === undefined) continue;
			const { changes } = db
				.prepare(`UPDATE "${table.name}" SET step = 'planned', session = '' WHERE name = ?`)
				.run(name);
			changed += Number(changes);
		} finally {
			db.close();
		}
	}
	return changed;
}

it("tells the lead of a person's own conversation with a thread, later and marked", async () => {
	await setUp(PLAIN);
	const { thread } = await dispatch("Audit", "c1");
	await eventually("the first report", async () => (await inputsOf(lead)).length === 1);
	const at = Date.now();
	await (await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: thread!, conversation: ROOT_MAIN });
		await withTicks(feed, "send")!.submit({ parts: ["And now?"], whenBusy: "steer", requestId: "two" }, ctx);
	}, context);
	await eventually("the second report", async () => (await inputsOf(lead)).length === 2);
	assert.ok(Date.now() - at >= 8_000, "it rested first");
	assert.match((await inputsOf(lead))[1]!, /own conversation with the thread/);
	assert.match((await inputsOf(lead))[1]!, /All done\./);
});

it("keeps an archived lead's reports until it is back, and never reports for a session moved in", async () => {
	await setUp(PLAIN);
	const archive = (workspace: string, archived: boolean) =>
		t.client(owner, context).then((client) =>
			client.root(async (ctx) => {
				const move = withTicks(await ctx.get(Workspace, { workspace: crew }), "move")!;
				await move.archiveWorkspace({ workspace: workspace as WorkspaceId, archived }, ctx);
			}, context),
		);
	const { thread } = await dispatch("Audit", "c1");
	await archive(lead, true);
	await eventually("the thread's answer", async () => {
		const [row] = await engine((e, ctx) => e.list({ crew }, ctx));
		return row?.state === "idle";
	});
	await new Promise((resolve) => setTimeout(resolve, 5_000));
	await archive(lead, false);
	await eventually("the report", async () => (await inputsOf(lead)).length === 1);
	assert.ok(thread);
	// A session of the person's own in the crew: no thread of the lead's.
	const own = await (await t.client(owner, context)).root(async (ctx) => {
		const make = withTicks(await ctx.get(Workspace, { workspace: crew }), "make")!;
		return (await make.makeWorkspace({ kind: SessionWorkspace.name, name: "Mine", input: {} }, ctx)).workspace;
	}, context);
	await (await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: own as never, conversation: ROOT_MAIN });
		await withTicks(feed, "send")!.submit({ parts: ["Hi"], whenBusy: "steer", requestId: "own" }, ctx);
	}, context);
	await new Promise((resolve) => setTimeout(resolve, 12_000));
	assert.equal((await inputsOf(lead)).length, 1, "nothing of it reached the lead");
});

const memoryAs = async <T>(
	principal: PiRoamPrincipal,
	at: WorkspaceId,
	fn: (memory: Reference<typeof CrewMemory.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> =>
	(await t.client(principal, context)).root(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: at, kind: CrewMemory.name, from: "" });
		const { rows } = await until(list.list, ({ rows }) => rows.length > 0, ctx);
		const thing = idOf(CrewMemory, rows[0]!)!;
		return fn(await ctx.get(CrewMemory.contract, { workspace: at, thing }), ctx);
	}, context);

/** Everything session `session`'s model was told in its system entries, as stored. */
const toldTo = async (session: SessionId): Promise<string> =>
	(await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
		const { items } = await withTicks(feed, "read")!.entries({ limit: 100, order: "ascending" }, ctx);
		return items
			.map((item) => JSON.stringify(item))
			.filter((text) => text.includes("pi.system"))
			.join("\n");
	}, context);

const say = async (session: SessionId, text: string, requestId: string) =>
	(await t.client(owner, context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation: ROOT_MAIN });
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "followUp", requestId }, ctx);
	}, context);

it("carries what the lead records into its next request and its threads', over a restart", async () => {
	await setUp([
		callAnswer("codemode", {
			code:
				'await tools.brandon__crew__control__record({ kind: "decision", title: "Use Postgres", why: "SQLite locks.", by: "person" });' +
				'await tools.brandon__crew__control__edit_notes({ edits: [{ old: "## Now\\n", new: "## Now\\n\\nMoving the shop.\\n" }] });' +
				'return await tools.brandon__crew__control__recall({ query: "postgres" });',
		}),
		"Noted.",
	]);
	await say(lead, "We use Postgres.", "m1");
	const as = { ...owner } as PiRoamPrincipal;
	const brief = () =>
		memoryAs(as, crew, async (memory, ctx) => (await withTicks(memory, "read")!.brief({}, ctx)).text);
	await eventually("the decision", async () => (await brief()).includes("Use Postgres"));
	await eventually("the notes", async () => (await brief()).includes("Moving the shop."));
	t = await t.restart(context);
	assert.match(await brief(), /Use Postgres[\s\S]*SQLite locks/);
	await say(lead, "And?", "m2");
	await eventually("the lead was told", async () => (await toldTo(lead)).includes("Use Postgres"));
	const { thread } = await dispatch("Audit", "c1");
	await eventually("the thread was told", async () => (await toldTo(thread!)).includes("Moving the shop."));
	// What a thread did is in the history without anyone recording it.
	const kinds = await eventually("the history", async () => {
		const found = await memoryAs(as, crew, (memory, ctx) =>
			withTicks(memory, "read")!.recall({ query: "audit" }, ctx),
		);
		return found.entries.length === 2 ? found.entries.map(({ kind }) => kind) : undefined;
	});
	assert.deepEqual(kinds, ["finished", "started"]);
});

it("lets only the lead write, replaces a decision, and gives it back when its successor is removed", async () => {
	await setUp(PLAIN);
	const { thread } = await dispatch("Audit", "c1");
	const agent = (session: SessionId): PiRoamPrincipal => ({ kind: "worker", session });
	const record = (session: SessionId, title: string, call: string, replaces?: string) =>
		memoryAs(agent(session), session as unknown as WorkspaceId, (memory, ctx) =>
			withTicks(memory, "keep")!.record(
				{ kind: "decision", title, why: "", by: "lead", call, ...(replaces === undefined ? {} : { replaces }) },
				ctx,
			),
		);
	await assert.rejects(record(thread!, "Mine now", "x1"), /only the crew's lead/);
	await assert.rejects(
		memoryAs(agent(thread!), thread as unknown as WorkspaceId, (memory, ctx) =>
			withTicks(memory, "keep")!.editNotes({ append: "x" }, ctx),
		),
		/only the crew's lead/,
	);
	const first = await record(lead, "Use SQLite", "d1");
	assert.deepEqual(await record(lead, "Use SQLite", "d1"), first, "one call records once");
	const second = await record(lead, "Use Postgres", "d2", first.id);
	await assert.rejects(record(lead, "Use MySQL", "d3", first.id), /was replaced/);
	const inForce = () =>
		memoryAs(
			{ ...owner } as PiRoamPrincipal,
			crew,
			async (ref, ctx) => (await withTicks(ref, "read")!.brief({}, ctx)).text,
		);
	assert.doesNotMatch(await inForce(), /Use SQLite/);
	await memoryAs({ ...owner } as PiRoamPrincipal, crew, (ref, ctx) =>
		withTicks(ref, "edit")!.remove({ id: second.id }, ctx),
	);
	assert.match(await inForce(), /Use SQLite/);
	assert.doesNotMatch(await inForce(), /Use Postgres/);
});

it("tells the lead of a thread archived or deleted while it worked, once each", async () => {
	await setUp([callAnswer("codemode", { code: 'await tools.bash({ command: "sleep 20" })' }), "All done."]);
	const works = (session: SessionId) =>
		eventually("the thread works", async () => {
			const rows = await engine((e, ctx) => e.list({ crew }, ctx));
			return rows.some((row) => row.thread === session && row.state === "working");
		});
	const first = (await dispatch("Slow one", "s1")).thread!;
	const second = (await dispatch("Slow two", "s2")).thread!;
	await works(first);
	await works(second);
	// A pass has to have seen them work.
	await new Promise((resolve) => setTimeout(resolve, 2_500));
	// The person at once with both, as fast as two presses.
	await (await t.client(owner, context)).root(async (ctx) => {
		const move = withTicks(await ctx.get(Workspace, { workspace: crew }), "move")!;
		await move.archiveWorkspace({ workspace: first, archived: true }, ctx);
		await move.removeWorkspace({ workspace: second }, ctx);
	}, context);
	const told = await eventually("both are told", async () => {
		const inputs = await inputsOf(lead);
		return inputs.length >= 2 ? inputs : undefined;
	});
	assert.equal(told.filter((text) => /Slow one[\s\S]*archived or deleted while it worked/.test(text)).length, 1);
	assert.equal(told.filter((text) => /Slow two[\s\S]*archived or deleted while it worked/.test(text)).length, 1);
	await new Promise((resolve) => setTimeout(resolve, 4_000));
	assert.equal((await inputsOf(lead)).length, 2, "each once");
});

it("says nothing of a thread put away at rest", async () => {
	await setUp(PLAIN);
	const { thread } = await dispatch("Audit", "c1");
	await eventually("its report", async () => (await inputsOf(lead)).length === 1);
	await (await t.client(owner, context)).root(async (ctx) => {
		const move = withTicks(await ctx.get(Workspace, { workspace: crew }), "move")!;
		await move.archiveWorkspace({ workspace: thread!, archived: true }, ctx);
	}, context);
	await new Promise((resolve) => setTimeout(resolve, 5_000));
	assert.equal((await inputsOf(lead)).length, 1);
});
