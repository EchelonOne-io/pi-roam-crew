// The memory thing on the server: its notes (a shared text the base keeps) over the engine's entries. An agent's write
// is the crew's lead's alone, checked by the engine from the caller, never from input.

import { type Caller, type FacetHost, forbidden, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CrewEngine } from "./engine.ts";
import { CrewMemory, NOTES_MAX, NotesText } from "./memory-contract.ts";
import { briefText, NOTES_START } from "./memory-rules.ts";
import { crewPlugin } from "./plugin.ts";

const Notes = crewPlugin.textServer(CrewMemory, NotesText, { maxLength: NOTES_MAX });

export function serveMemory(host: FacetHost<PiRoamPrincipal>): void {
	thingServer(host, CrewMemory, {
		texts: [Notes],
		making: async ({ thing: memory, workspace: crew }, ctx) => {
			await Notes.start(memory, NOTES_START, ctx);
			await (await ctx.get(CrewEngine, {})).memory({ crew, memory }, ctx);
		},
		deleted: async (memory, ctx) => {
			await (await ctx.get(CrewEngine, {})).forgetMemory({ memory }, ctx);
		},
		implement: ({ thing: memory, caller, self }) => {
			const engine = self.get(CrewEngine, {});
			const notes = Notes.at(self, memory, caller);
			const lead = leadOf(caller);
			return {
				...notes.members,
				decisions: () => self.list("decisions", [[engine.entries.decisions, { memory }]], { first: 100 }).value,
				entries: () => self.list("entries", [[engine.entries.all, { memory }]], { first: 100 }).value,
				brief: async (_args, ctx) => {
					const { text } = await notes.read(ctx);
					const { entries, more } = await engine.inForce({ memory }, ctx);
					return { text: briefText(text, entries, more) };
				},
				recall: (args, ctx) => engine.recall({ memory, ...args }, ctx),
				editNotes: async ({ edits, append }, ctx) => {
					await engine.checkLead({ memory, lead: lead() }, ctx);
					if (edits !== undefined && edits.length > 0) await notes.replace(edits, ctx);
					if (append !== undefined) {
						const { text } = await notes.read(ctx);
						await notes.setText(`${text.trimEnd()}\n\n${append}\n`, ctx, { base: text });
					}
					return null;
				},
				record: (args, ctx) => engine.record({ memory, lead: lead(), ...args }, ctx),
				remove: ({ id }, ctx) => engine.removeEntry({ memory, id }, ctx),
			};
		},
	});
}

const leadOf = (caller: Caller) => () => {
	if (caller.kind !== "agent") throw forbidden("crew: only the crew's lead does this");
	return caller.session;
};
