// The crew on the server: its place kind (which makes its lead), its control thing (the lead's way to its threads) and
// the engine behind both (`engine.ts`).

import { defineFacet, forbidden, invalid, until, Workspace } from "@earendil-works/pi-roam/v1";
import { serveSelections, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { keepLeads } from "./agents-dock.ts";
import { Crew, CrewControl, CrewPlaces } from "./contract.ts";
import { CrewEngine, serveEngine } from "./engine.ts";
import { CrewMemory } from "./memory-contract.ts";
import { serveMemory } from "./memory-server.ts";

export default defineFacet((host, self) => {
	serveSelections(host, [CrewPlaces]);
	serveEngine(host);
	serveMemory(host);
	keepLeads(self);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(CrewEngine, {})).sessionGone({ session }, ctx);
	});
	workspaceServer(host, Crew, {
		making: async ({ workspace: crew, parent, by }, ctx) => {
			if (by.kind !== "person") throw forbidden("crew: a person sets a crew up");
			const place = await ctx.get(Workspace, { workspace: parent });
			try {
				const { opensWith } = await until(place.info, () => true, ctx);
				const engine = await ctx.get(CrewEngine, {});
				await engine.begin(
					{ crew, project: parent, owner: by.person, before: JSON.stringify(opensWith ?? null) },
					ctx,
				);
			} finally {
				place.release();
			}
			return {
				things: [
					{ kind: CrewControl, name: "Crew control", input: {}, fixed: true },
					{ kind: CrewMemory, name: "Memory", input: {}, fixed: true },
				],
			};
		},
		made: async ({ workspace: crew }, ctx) => {
			await (await ctx.get(CrewEngine, {})).lead({ crew }, ctx);
		},
		deleted: async (crew, ctx) => {
			await (await ctx.get(CrewEngine, {})).forget({ crew }, ctx);
		},
	});
	thingServer(host, CrewControl, {
		making: async ({ thing: control, workspace: crew }, ctx) => {
			await (await ctx.get(CrewEngine, {})).control({ crew, control }, ctx);
		},
		implement: ({ thing: control, caller, self }) => {
			const engine = self.get(CrewEngine, {});
			const row = self.liveQuery(engine.crews.ofControl, { control }, { first: 1 });
			const threads = self.liveQuery(engine.threads.ofControl, { control }, { first: 1_000 });
			/** The crew, for its lead's agents alone: threads see this thing too. */
			const mine = (ctx: Parameters<typeof engine.crewOf>[1]) => {
				if (caller.kind !== "agent") throw invalid("args", "crew: only the crew's lead does this");
				return engine.crewOf({ control, lead: caller.session }, ctx);
			};
			return {
				lead: () => self.derive([row], ([{ rows }]) => rows[0]?.lead || null),
				before: () => self.derive([row], ([{ rows }]) => rows[0]?.before ?? "null"),
				project: () => self.derive([row], ([{ rows }]) => rows[0]?.project ?? null),
				threads: () =>
					self.derive([threads], ([{ rows }]) => rows.flatMap(({ session }) => (session === "" ? [] : [session]))),
				dispatch: async (args, ctx) => engine.dispatch({ crew: await mine(ctx), args }, ctx),
				tell: async (args, ctx) => engine.tell({ crew: await mine(ctx), ...args }, ctx),
				list: async (_args, ctx) => engine.list({ crew: await mine(ctx) }, ctx),
				answers: async ({ thread, entries }, ctx) =>
					engine.answers({ crew: await mine(ctx), thread, entries: entries ?? 1 }, ctx),
				stop: async ({ thread }, ctx) => engine.stop({ crew: await mine(ctx), thread }, ctx),
			};
		},
	});
});
