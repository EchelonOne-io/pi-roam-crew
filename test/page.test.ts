// The whole app in a browser, as a person uses a crew: set it up from the project's menu, ask the lead, open the
// thread and go back, on a desktop and on a phone. A full page: the coding app's sidebar and address are the subject.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	BROWSER_SKIP,
	callAnswer,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { Crew } from "../contract.ts";
import { CrewEngine } from "../engine.ts";
import { CrewMemory } from "../memory-contract.ts";
import { pluginCopy, unexpected } from "./source.ts";

let page: OpenedPage | undefined;
let folders: string[] = [];
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	for (const each of folders) await rm(each, { recursive: true, force: true });
	folders = [];
});

const SCRIPT = [
	callAnswer("codemode", {
		code:
			'await tools.brandon__crew__control__record({ kind: "decision", title: "Guard the pay button on the server", why: "A disabled button alone still lets two requests through.", by: "person" });' +
			"return await tools.brandon__crew__control__dispatch(" +
			'{ name: "Fix checkout", task: "Fix the double charge.", worktree: true });',
	}),
	"Fixed the double charge. Tests pass.",
];

it("sets a crew up, asks the lead, and opens its thread", { skip: BROWSER_SKIP }, async () => {
	await mkdir(SHOTS, { recursive: true });
	const top = await realpath(await mkdtemp(join(tmpdir(), "crew-page-")));
	const repo = join(top, "webshop");
	await mkdir(repo);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: repo });
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@example.com");
	git("config", "user.name", "T");
	await writeFile(join(repo, "a.txt"), "a");
	git("add", ".");
	git("commit", "-qm", "first");
	const source = await pluginCopy();
	folders = [top, source];
	page = await openPage(
		{
			plugins: [source, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			colorScheme: "dark",
			ownServer: "makes sessions",
		},
		context,
	);
	const { browser, server, as } = page;
	const project = await server.host.root(async (ctx): Promise<WorkspaceId> => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const provider = await testModelProvider(server, { workspace: pi, by: as, script: SCRIPT }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const by = { kind: "person", person: as.person } as const;
		const input = { folder: ids.folder(repo), model };
		return (await makeWorkspace(things, Project, { workspace: pi, name: "webshop", input, by }, ctx)).workspace;
	}, context);
	await page.open("/?app=pi.coding.app");
	const row = `[data-coding-row="${project}"]`;
	await browser.wait(`document.querySelector('${row}') !== null`);
	// The row's menu, by a right click, then its item.
	await browser.evaluate(
		`(() => { const row = document.querySelector('${row}'); const { x, y } = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x + 5, clientY: y + 5 })); })()`,
	);
	const item = `[...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.includes("Set up Crew"))`;
	await browser.wait(`${item} !== undefined`);
	await browser.evaluate(`${item}.click()`);
	const act = `[...document.querySelectorAll("[data-crew-set-up] button")].find((each) => each.textContent.includes("Set up Crew"))`;
	await browser.wait(`${act} !== undefined`);
	await browser.screenshot(join(SHOTS, "crew-0-setup.png"));
	await browser.evaluate(`${act}.click()`);
	const composer = '[data-crew] [contenteditable="true"], [data-crew] textarea';
	await browser.wait(`document.querySelector('${composer}') !== null`);
	await browser.screenshot(join(SHOTS, "crew-1-lead.png"));
	await browser.type(composer, "Fix the double charge in checkout");
	await browser.enter();
	await browser.wait(`document.querySelector("[data-crew-thread]") !== null`);
	await browser.wait(`document.querySelector("[data-crew-report]") !== null`);
	await browser.wait(`document.querySelector('[data-crew-group="review"] [data-crew-thread]') !== null`);
	await browser.screenshot(join(SHOTS, "crew-2-report.png"));
	const crews = await browser.evaluate<number>(
		`document.querySelectorAll('[data-coding-places] [data-coding-row]').length`,
	);
	assert.equal(crews, 2, "the sidebar shows the project and its crew, no session");
	await browser.click("[data-crew-thread]");
	await browser.wait(`document.querySelector('[data-crew-thread][aria-current="page"]') !== null`);
	await browser.wait(
		`document.querySelector("[data-crew] [data-coding-session]")?.textContent.includes("double charge")`,
	);
	await browser.screenshot(join(SHOTS, "crew-3-thread.png"));
	await browser.wait(`document.querySelector('[data-crew-group="done"] [data-crew-thread]') !== null`);
	// Folded, Done keeps its count and the thread shown; from the lead it is the count alone, also after a reload.
	const fold = '[data-crew-fold="done"]';
	await browser.click(fold);
	await browser.wait(`document.querySelector('${fold}').getAttribute("aria-expanded") === "false"`);
	assert.equal(
		await browser.evaluate(`document.querySelectorAll("[data-crew-thread]").length`),
		1,
		"the one shown stays",
	);
	await browser.click("[data-crew-lead]");
	await browser.wait(`document.querySelector("[data-crew-thread]") === null`);
	assert.match(await browser.text(fold), /Done\s*1/);
	await browser.screenshot(join(SHOTS, "crew-17-folded.png"));
	await browser.reload();
	await browser.wait(`document.querySelector('${fold}')?.getAttribute("aria-expanded") === "false"`);
	assert.equal(await browser.evaluate(`document.querySelector("[data-crew-thread]")`), null, "still folded");
	await browser.click(fold);
	await browser.wait(`document.querySelector("[data-crew-thread]") !== null`);
	await browser.click("[data-crew-thread]");
	await browser.wait(`document.querySelector('[data-crew-thread][aria-current="page"]') !== null`);
	await browser.back();
	await browser.wait(`document.querySelector('[data-crew-lead][aria-current="page"]') !== null`);
	// Nothing scrolls sideways, and the session's box fills the crew's.
	const wide = await browser.evaluate<boolean>(`document.documentElement.scrollWidth <= innerWidth`);
	assert.ok(wide, "no sideways scroll");
	await browser.size(PHONE);
	await browser.wait(`document.querySelector("[data-crew-bar]") !== null`);
	await browser.screenshot(join(SHOTS, "crew-4-phone.png"));
	await browser.click("[data-crew-bar]");
	await browser.wait(`document.querySelector("[data-crew-thread]") !== null`);
	await browser.settled("[data-crew-list]");
	await browser.screenshot(join(SHOTS, "crew-5-phone-list.png"));
	await browser.click("[data-crew-thread]");
	await browser.wait(
		`document.querySelector("[data-crew] [data-coding-session-header]")?.textContent.includes("Fix checkout") && document.querySelector("[data-crew-list]") === null`,
	);
	await browser.screenshot(join(SHOTS, "crew-6-phone-thread.png"));
	// On a phone too, from the sheet over the thread itself: closed, the lead shows; restored there, it opens again.
	await browser.click("[data-crew-bar]");
	await browser.wait(`document.querySelector("[data-crew-archive]") !== null`);
	await browser.settled("[data-crew-list]");
	await browser.screenshot(join(SHOTS, "crew-12-phone-actions.png"));
	await browser.click("[data-crew-archive]");
	await browser.wait(`document.querySelector("[data-crew-thread]") === null`);
	await browser.evaluate(
		`[...document.querySelectorAll("button")].find((each) => each.textContent === "Close").click()`,
	);
	await browser.wait(
		`document.querySelector("[data-crew-list]") === null && document.querySelector("[data-crew] [data-coding-session-header]")?.textContent.includes("Lead")`,
	);
	await browser.click("[data-crew-bar]");
	await browser.wait(`document.querySelector("[data-crew-list]") !== null`);
	await browser.evaluate(
		`[...document.querySelectorAll("[data-crew-list] button")].find((each) => each.textContent === "Archived").click()`,
	);
	await browser.wait(`document.querySelector("[data-crew-restore]") !== null`);
	await browser.settled("[data-crew-restore]");
	await browser.click("[data-crew-restore]");
	await browser.wait(`document.querySelector("[data-crew-thread]") !== null`);
	await browser.settled("[data-crew-thread]");
	await browser.click("[data-crew-thread]");
	await browser.wait(
		`document.querySelector("[data-crew] [data-coding-session-header]")?.textContent.includes("Fix checkout") && document.querySelector("[data-crew-list]") === null`,
	);
	await browser.size(DESKTOP);
	// Put away from the list, the thread shown gives way to the lead; restored, it is back.
	await browser.wait(`document.querySelector('[data-crew-thread][aria-current="page"]') !== null`);
	const hover = await browser.box("[data-crew-thread]");
	await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: hover.x + 20, y: hover.y + 10 });
	await browser.screenshot(join(SHOTS, "crew-10-actions.png"));
	await browser.click("[data-crew-archive]");
	await browser.wait(
		`document.querySelector("[data-crew-thread]") === null && document.querySelector('[data-crew-lead][aria-current="page"]') !== null`,
	);
	await browser.evaluate(
		`[...document.querySelectorAll("[data-crew-list] button")].find((each) => each.textContent === "Archived").click()`,
	);
	await browser.wait(`document.querySelector("[data-crew-archived] [data-crew-restore]") !== null`);
	await browser.click("[data-crew-restore]");
	await browser.wait(
		`document.querySelector("[data-crew-thread]") !== null && document.querySelector("[data-crew-archived]") === null`,
	);
	await browser.wait(`document.querySelector("[data-crew-memory-row]") !== null`);
	await browser.click("[data-crew-memory-row]");
	await browser.wait(`document.querySelector('[data-crew-history] [data-kind="finished"]') !== null`);
	await browser.wait(`document.querySelector('[data-crew-decisions] [data-crew-entry]') !== null`);
	// The editor is in a shadow root (the base's `TextEditor`): the text goes in as typed, by the browser.
	const editor = `[...document.querySelectorAll("[data-crew-memory] section *")].find((each) => each.shadowRoot)?.shadowRoot.querySelector(".cm-content")`;
	await browser.wait(`${editor} != null`);
	await browser.evaluate(`${editor}.focus()`);
	await browser.call("Input.insertText", { text: "We ship on Fridays. " });
	const memory = await server.host.root(async (ctx) => {
		const [crewRow] = (await until((await ctx.get(Workspace, { workspace: project })).children, () => true, ctx))
			.rows;
		const list = await ctx.get(ThingsList, { workspace: crewRow!.workspace, kind: CrewMemory.name, from: "" });
		const { rows } = await until(list.list, (now) => now.rows.length > 0, ctx);
		return { workspace: crewRow!.workspace, thing: idOf(CrewMemory, rows[0]!)! };
	}, context);
	// What the person typed is what the lead's next request carries.
	for (let tries = 0; ; tries++) {
		const { text } = await server.host.root(
			async (ctx) => withTicks(await ctx.get(CrewMemory.contract, memory), "read")!.brief({}, ctx),
			context,
		);
		if (text.includes("We ship on Fridays.")) break;
		assert.ok(tries < 50, "the notes reached the server");
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	await browser.screenshot(join(SHOTS, "crew-8-memory.png"));
	await browser.type("[data-crew-history] input", "double charge");
	await browser.wait(`document.querySelectorAll('[data-crew-history] [data-crew-entry]').length === 2`);
	await browser.type("[data-crew-history] input", " zebra");
	await browser.wait(`document.querySelector('[data-crew-history] [data-crew-entry]') === null`);
	await browser.size(PHONE);
	await browser.wait(`document.querySelector("[data-crew-bar]") !== null`);
	await browser.screenshot(join(SHOTS, "crew-9-memory-phone.png"));
	assert.ok(await browser.evaluate(`document.documentElement.scrollWidth <= innerWidth`), "no sideways scroll");
	// Deleted while it shows: asked first, saying where its files stay; then the lead is back.
	await browser.size(DESKTOP);
	await browser.wait(`document.querySelector("nav [data-crew-thread]") !== null`);
	await browser.click("[data-crew-thread]");
	await browser.wait(`document.querySelector('[data-crew-thread][aria-current="page"]') !== null`);
	await browser.click("[data-crew-delete]");
	await browser.wait(`document.querySelector("[data-crew-ask]")?.textContent.includes("webshop_worktrees")`);
	await browser.settled("[data-crew-ask]");
	await browser.screenshot(join(SHOTS, "crew-11-delete.png"));
	await browser.evaluate(
		`[...document.querySelectorAll("[data-crew-ask] button")].find((each) => each.textContent === "Delete").click()`,
	);
	await browser.wait(
		`document.querySelector("[data-crew-thread]") === null && document.querySelector('[data-crew-lead][aria-current="page"]') !== null`,
	);
	await browser.wait(`document.querySelector("[data-crew-ask]") === null`);
	// Turned off, the project opens on its own view again; the crew stays.
	await browser.size(DESKTOP);
	const crewRow = "[data-coding-places] [data-coding-row]:has([data-coding-row-name])";
	const find = `[...document.querySelectorAll('${crewRow}')].find((each) => each.textContent.includes("webshop crew"))`;
	await browser.wait(`${find} !== undefined`);
	const off = `[...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.includes("Stop opening the project"))`;
	// The sidebar takes the drawer's place a moment after the resize: a right click on a row going away opens nothing.
	await browser.evaluate(
		`(async () => { while (${off} === undefined) { const row = ${find}; const { x, y } = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x + 5, clientY: y + 5 })); await new Promise((done) => setTimeout(done, 500)); } })()`,
	);
	await browser.evaluate(`${off}.click()`);
	const yes = `[...document.querySelectorAll("[data-crew-turn-off] button")].find((each) => each.textContent.includes("Stop opening here"))`;
	await browser.wait(`${yes} !== undefined`);
	await browser.evaluate(`${yes}.click()`);
	await browser.wait(`document.querySelector("[data-crew-turn-off]") === null`);
	await browser.screenshot(join(SHOTS, "crew-7-off.png"));
	await page.open("/?app=pi.coding.app");
	await browser.wait(`document.querySelector('${row}') !== null`);
	await browser.click(row);
	await browser.wait(`document.querySelector("[data-coding-project]") !== null`);
	assert.deepEqual(browser.errors, []);
	assert.deepEqual(unexpected(server.errors), []);
});

it(
	"says under a folded project what its crew is doing, live, and nothing at rest",
	{ skip: BROWSER_SKIP },
	async () => {
		await mkdir(SHOTS, { recursive: true });
		const top = await realpath(await mkdtemp(join(tmpdir(), "crew-rail-")));
		const source = await pluginCopy();
		folders = [top, source];
		page = await openPage(
			{
				plugins: [source, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: DESKTOP,
				colorScheme: "dark",
				ownServer: "makes sessions",
			},
			context,
		);
		const { browser, server, as } = page;
		const script = [callAnswer("codemode", { code: 'await tools.bash({ command: "sleep 12" })' }), "Done."];
		const by = { kind: "person", person: as.person } as const;
		const { project, crew } = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const provider = await testModelProvider(server, { workspace: pi, by: as, script }, context);
			const input = {
				folder: ids.folder(top),
				model: { provider, model: ids.model("faux-1"), thinking: "off" } as const,
			};
			const place = (name: string) => makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx);
			const { workspace: project } = await place("A project with a rather long name for the sidebar");
			await place("quiet");
			const { workspace: crew } = await makeWorkspace(
				things,
				Crew,
				{ workspace: project, name: "crew", input: {}, by },
				ctx,
			);
			return { project, crew };
		}, context);
		const row = `[data-coding-row="${project}"]`;
		const status = `[data-crew-status="${crew}"]`;
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector('${row}') !== null`);
		assert.equal(await browser.evaluate(`document.querySelector("[data-crew-status]")`), null, "nothing at rest");
		const height = (await browser.box(row)).height;
		const dispatch = (name: string) =>
			server.host.root(
				async (ctx) =>
					(await ctx.get(CrewEngine, {})).dispatch(
						{ crew, args: { name, task: "Wait.", worktree: false, call: name } },
						ctx,
					),
				context,
			);
		await dispatch("One");
		await dispatch("Two");
		await browser.wait(
			`document.querySelector('${status} [data-status="working"]')?.textContent.includes("2 working")`,
		);
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-coding-row]').length`), 2, "still folded");
		// Below the name, inside the project's own row, which grew for it.
		const [name, line] = [await browser.box(row), await browser.box(status)];
		assert.ok(line.y >= name.y + height - 1, "under the name");
		assert.ok(
			await browser.evaluate(
				`document.querySelector('${status}').parentElement.contains(document.querySelector('${row}'))`,
			),
		);
		await browser.screenshot(join(SHOTS, "crew-13-rail-working.png"));
		await browser.wait(
			`document.querySelector('${status} [data-status="review"]')?.textContent.includes("2 to review")`,
		);
		await browser.wait(`document.querySelector('${status} [data-status="working"]') === null`);
		// The reports set the lead to work: said apart from the threads.
		await browser.wait(
			`document.querySelector('${status} [data-status="lead"]')?.textContent.includes("Lead working")`,
		);
		await browser.screenshot(join(SHOTS, "crew-16-rail-lead.png"));
		await dispatch("Three");
		await browser.wait(
			`document.querySelector('${status} [data-status="working"]')?.textContent.includes("1 working")`,
		);
		await browser.screenshot(join(SHOTS, "crew-14-rail-both.png"));
		// A press on the line opens the project, as one on its name.
		await browser.wait(`document.querySelector('${status}') !== null`);
		const at = await browser.box(status);
		const mouse = { x: at.x + 20, y: at.y + at.height / 2, button: "left", clickCount: 1 };
		await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", ...mouse });
		await browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...mouse });
		await browser.wait(`location.pathname.includes("${project}")`);
		await browser.size(PHONE);
		await browser.wait(`innerWidth < 768`);
		await page.open("/?app=pi.coding.app");
		await browser.wait(`document.querySelector("[data-coding-rail-open]") !== null`);
		await browser.click("[data-coding-rail-open]");
		// Its own box, in the drawer once it has come to rest.
		await browser.wait(
			`(() => { const box = document.querySelector('${status}')?.getBoundingClientRect(); return box !== undefined && box.width > 0 && box.left >= 0 && box.right <= innerWidth && document.getAnimations().every((each) => each.effect?.target?.closest?.("[data-crew-status]")); })()`,
		);
		await browser.screenshot(join(SHOTS, "crew-15-rail-phone.png"));
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(unexpected(server.errors), []);
	},
);

it(
	"keeps the sessions of no project under one line, folded, each with its own menu",
	{ skip: BROWSER_SKIP },
	async () => {
		await mkdir(SHOTS, { recursive: true });
		const top = await realpath(await mkdtemp(join(tmpdir(), "crew-loose-")));
		const source = await pluginCopy();
		folders = [top, source];
		page = await openPage(
			{
				plugins: [source, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: DESKTOP,
				colorScheme: "dark",
				ownServer: "makes sessions",
			},
			context,
		);
		const { browser, server, as } = page;
		const by = { kind: "person", person: as.person } as const;
		const made = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "webshop", input: { folder: ids.folder(top) }, by },
				ctx,
			);
			const session = async (workspace: WorkspaceId, name: string) =>
				(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace;
			return {
				project,
				inside: await session(project, "Inside the project"),
				one: await session(pi, "Loose one"),
				two: await session(pi, "Loose two"),
				three: await session(pi, "Loose three"),
			};
		}, context);
		await page.open("/?app=pi.coding.app");
		const line = "[data-crew-no-project] > ul button[aria-expanded]";
		const seen = (id: string) =>
			`[...document.querySelectorAll('[data-coding-row="${id}"]')].filter((each) => each.checkVisibility()).length`;
		await browser.wait(`document.querySelector('${line}')?.textContent.includes("No project")`);
		assert.match(await browser.text(line), /No project\s*3/);
		for (const id of [made.one, made.two, made.three])
			assert.equal(await browser.evaluate(seen(id)), 0, "folded away");
		assert.equal(await browser.evaluate(seen(made.project)), 1, "the project stays");
		await browser.screenshot(join(SHOTS, "crew-18-no-project.png"));
		await browser.click(line);
		await browser.wait(`${seen(made.one)} === 1 && ${seen(made.two)} === 1 && ${seen(made.three)} === 1`);
		await browser.screenshot(join(SHOTS, "crew-19-no-project-open.png"));
		// A session shown stays in sight when the line is folded over it.
		await browser.click(`[data-crew-loose="${made.two}"] [data-coding-row]`);
		await browser.wait(`location.pathname.includes("${made.two}")`);
		await browser.click(line);
		await browser.wait(`${seen(made.one)} === 0 && ${seen(made.two)} === 1`);
		// Its own menu: pinned, it is in Pinned and no longer counted here.
		await browser.evaluate(
			`(() => { const row = document.querySelector('[data-crew-loose="${made.two}"] [data-coding-row]'); const { x, y } = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: x + 5, clientY: y + 5 })); })()`,
		);
		const pin = `[...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent.trim() === "Pin")`;
		await browser.wait(`${pin} !== undefined`);
		await browser.evaluate(`${pin}.click()`);
		await browser.wait(`document.querySelector('[data-coding-pinned-item="${made.two}"]') !== null`);
		await browser.wait(
			`${seen(made.two)} === 1 && /No project\\s*2/.test(document.querySelector('${line}').textContent)`,
		);
		// One inside a project is the project's alone.
		assert.equal(await browser.evaluate(`document.querySelector('[data-crew-loose="${made.inside}"]')`), null);
		// Folded or open, kept over a reload.
		await browser.click(line);
		await browser.wait(`${seen(made.one)} === 1`);
		await browser.reload();
		await browser.wait(`${seen(made.one)} === 1`);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(unexpected(server.errors), []);
	},
);
