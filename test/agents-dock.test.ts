// Beside Agents Dock at its harshest (automatic, idle sessions deleted): a crew's lead stays, an ordinary session
// goes, and a person can still archive the lead. Runs where Agents Dock's repository is beside this one.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
	type AnyKind,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner as machineOwner, TEST_MODEL_PROVIDER, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Crew } from "../contract.ts";
import { pluginCopy } from "./source.ts";

const DOCK = fileURLToPath(new URL("../../pi-roam-agents-dock/", import.meta.url));
const DAY = 24 * 60 * 60 * 1000;

async function copyTo(folder: string): Promise<string> {
	await mkdir(folder, { recursive: true });
	for (const name of await readdir(DOCK))
		if (/\.(tsx?|json|css)$/.test(name)) await copyFile(join(DOCK, name), join(folder, name));
	return folder;
}

it("never lets Agents Dock settle a lead by itself", { skip: !existsSync(DOCK) }, async () => {
	const top = await mkdtemp(join(tmpdir(), "crew-dock-"));
	const crewPlugin = await pluginCopy();
	const dock = await copyTo(join(top, "agents-dock"));
	// Its contract as this test's Pi Roam reads it: from beside this repository's `node_modules`.
	const inside = await copyTo(fileURLToPath(new URL("../.dock-contract/", import.meta.url)));
	const t = await testServer({ plugins: [crewPlugin, dock, TEST_MODEL_PROVIDER] }, context);
	try {
		const { SettleConfigKind } = (await import(pathToFileURL(join(inside, "contract.ts")).href)) as {
			// biome-ignore lint/suspicious/noExplicitAny: another repository's kind, typed there.
			SettleConfigKind: any;
		};
		const owner = await machineOwner(t, context);
		const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			(await t.client(owner, context)).root(fn, context);
		const by = { kind: "person", person: owner.person } as const;
		const { pi, project, plain } = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const input = { folder: ids.folder(top) };
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "shop", input, by },
				ctx,
			);
			const { workspace: plain } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: "Old chat", input: {}, by },
				ctx,
			);
			return { pi, project, plain };
		}, context);
		const crew = await as(async (ctx) => {
			const make = withTicks(await ctx.get(Workspace, { workspace: project }), "make")!;
			return (await make.makeWorkspace({ kind: Crew.name, name: "shop crew", input: {} }, ctx)).workspace;
		});
		const lead = await t.host.root(async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace: crew });
			const { rows } = await until(ref.children, (now) => now.rows.length > 0, ctx);
			return rows[0]!.workspace;
		}, context);
		const settle = <T>(fn: (thing: Record<string, (...args: unknown[]) => Promise<T>>, ctx: unknown) => Promise<T>) =>
			as(async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: pi, kind: SettleConfigKind.name, from: "" });
				const { rows } = await until(list.list, (now) => now.rows.length > 0, ctx);
				const thing = idOf(SettleConfigKind as AnyKind, rows[0]!)!;
				return fn((await ctx.get(SettleConfigKind.contract, { workspace: pi, thing })) as never, ctx);
			});
		await settle((dock, ctx) =>
			dock.updateSettings!({ mode: "auto-archive", inactivityDays: 1, inactivityAction: "delete" }, ctx),
		);
		// The engine names the lead a moment after making it.
		const old = Date.now() - 30 * DAY;
		const scan = (sessions: readonly WorkspaceId[]) =>
			settle((dock, ctx) =>
				dock.scanSessions!(
					{
						sessions: sessions.map((session) => ({ session, sessionName: "x", touchedAt: old })),
						forceRefresh: true,
						allowAutoArchive: true,
					},
					ctx,
				),
			) as Promise<{ statuses: { session: string; settled: boolean }[]; autoSettled: { session: string }[] }>;
		const { statuses, autoSettled } = await scan([lead, plain]);
		assert.deepEqual(
			autoSettled.map(({ session }) => session),
			[plain],
			"the ordinary session went, the lead did not",
		);
		assert.equal(statuses.find(({ session }) => session === lead)?.settled, false, "nor is it offered as settled");
		const left = async (place: WorkspaceId) =>
			t.host.root(
				async (ctx) =>
					(await until((await ctx.get(Workspace, { workspace: place })).children, () => true, ctx)).rows.map(
						(row) => row.workspace,
					),
				context,
			);
		assert.ok((await left(crew)).includes(lead));
		assert.ok(!(await left(project)).includes(plain));
		// A person's own act is theirs.
		await settle((dock, ctx) => dock.settleSession!({ session: lead, action: "archive" }, ctx));
		assert.ok(!(await left(crew)).includes(lead));
	} finally {
		await t.close(context);
		for (const each of [top, crewPlugin, inside]) await rm(each, { recursive: true, force: true });
	}
});
