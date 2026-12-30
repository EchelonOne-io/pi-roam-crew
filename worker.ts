// The crew on a session's worker. In the crew's lead: the tools over its threads and how to lead; in a thread the lead
// started: what a thread is. Any other session in the crew (one moved in by hand) gets nothing. The lead's subagents
// get neither the tools (`scope: "main"`) nor the lead's instructions.

import {
	agentTool,
	arr,
	bool,
	type Context,
	contribute,
	defineFacet,
	int,
	invalid,
	nul,
	obj,
	opt,
	reportError,
	SessionId,
	str,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ANSWER_ENTRIES_MAX, ControlAnswer } from "@earendil-works/pi-roam/v1/sessions";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	answered,
	defineTool,
	getThingWith,
	type HeldThing,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { CrewControl, type CrewControlId, DISPATCH_FIELDS, ThreadInfo, ThreadMessage } from "./contract.ts";
import {
	CrewMemory,
	type CrewMemoryId,
	NOTES_FIELDS,
	RECALL_FIELDS,
	RECORD_FIELDS,
	Recalled,
} from "./memory-contract.ts";
import { crewPlugin } from "./plugin.ts";
import {
	CREW_DESCRIPTION,
	CREW_INSTRUCTIONS,
	LEAD_MEMORY,
	LEAD_PROMPT,
	THREAD_MEMORY,
	THREAD_PROMPT,
} from "./prompts.ts";

export default defineFacet((host) => {
	contribute(host, crewPlugin.id("agent"), (self) => {
		const settings = self.registry(SessionSettings);
		/** The crew's memory as this session holds it, and what was last read of it. */
		let memory: HeldThing<typeof CrewMemory> | undefined;
		let last: { readonly thing: CrewMemoryId; readonly text: string } | undefined;
		thingHarness(self, CrewMemory, (things) => {
			memory = things.at(-1);
			return {};
		});
		thingHarness(self, CrewControl, (things, { here }) => {
			const nearest = things.at(-1);
			const use = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			if (nearest === undefined || use === undefined) return {};
			const own = here.info.value.workspace;
			const again = againAll(
				againWhen([use.lead], (lead) => lead === own),
				againWhen([use.threads], (threads) => threads.some((thread) => thread === own)),
			);
			/** The memory as this request carries it: what was read last where it can't be read now, never a failed request. */
			const remembered = (intro: string) => ({
				key: "crew_memory",
				render: async (
					{ conversationId }: { conversationId: Parameters<typeof conversationKey>[0] },
					context: Context,
				) => {
					if (memory === undefined || !isMain(conversationId)) return undefined;
					const { thing, ref } = memory;
					try {
						const read = withTicks(ref, "read");
						if (read === undefined) return undefined;
						const { text } = await chord((ctx) => read.brief({}, ctx), context);
						last = { thing, text };
					} catch (error) {
						if (context.abortSignal?.aborted === true) throw error;
						reportError("crew: the memory could not be read", error, context);
					}
					return last?.thing === thing ? `${intro}\n\n${last.text}` : undefined;
				},
			});
			const isMain = (conversation: Parameters<typeof conversationKey>[0]) => {
				const now = settings.value;
				return now?.known === true && conversationKey(conversation) === now.main;
			};
			if (use.lead.value === own)
				return {
					description: CREW_DESCRIPTION,
					instructions: CREW_INSTRUCTIONS,
					tools: [...leadTools(nearest.thing), ...memoryTools(() => memory?.thing)],
					prompt: [
						{
							key: "crew",
							render: ({ conversationId }) => (isMain(conversationId) ? LEAD_PROMPT : undefined),
						},
						remembered(LEAD_MEMORY),
					],
					again,
				};
			if (use.threads.value.some((thread) => thread === own))
				return {
					prompt: [
						{
							key: "crew",
							render: ({ conversationId }) => (isMain(conversationId) ? THREAD_PROMPT : undefined),
						},
						remembered(THREAD_MEMORY),
					],
					again,
				};
			return { again };
		});
	});
});

/** The lead's tools over control thing `control`. */
function leadTools(control: CrewControlId) {
	return [
		defineTool({
			name: agentTool(CrewControl.name, "dispatch"),
			description:
				"Starts a thread (a session of its own the person can open) on `task`, its whole brief. `worktree: true` gives " +
				"it a git branch and folder of its own, for work that changes files; false works in the project's folder. " +
				"`model` left out: the project's. Answers at once with its `thread` id; its report comes to you as a message.",
			parameters: obj(DISPATCH_FIELDS),
			structuredOutputSchema: ThreadInfo,
			scope: "main",
			execute: async (args, api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await getThingWith(CrewControl, control, "use", ctx)).dispatch(
								{ ...args, call: String(api.taskId) },
								ctx,
							),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(CrewControl.name, "tell"),
			description:
				"Sends `message` to a thread you started: into its run under way, else it starts one. Its answer comes back as a report.",
			parameters: obj({ thread: SessionId, message: ThreadMessage }),
			structuredOutputSchema: obj({ sent: nul() }),
			scope: "main",
			execute: async ({ thread, message }, api, context) =>
				answered({
					sent: await chord(
						async (ctx) =>
							(await getThingWith(CrewControl, control, "use", ctx)).tell(
								{ thread, message, call: String(api.taskId) },
								ctx,
							),
						context,
					),
				}),
		}),
		defineTool({
			name: agentTool(CrewControl.name, "list"),
			description:
				"Lists the threads you started: each one's `thread`, `name`, `state` (starting, working, idle: finished its last " +
				"run, failed, stopped, not-started, archived), `folder` and `branch`.",
			parameters: obj({}),
			structuredOutputSchema: obj({ threads: arr(ThreadInfo) }),
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered({
					threads: [
						...(await chord(
							async (ctx) => (await getThingWith(CrewControl, control, "use", ctx)).list({}, ctx),
							context,
						)),
					],
				}),
		}),
		defineTool({
			name: agentTool(CrewControl.name, "answers"),
			description:
				"Reads a thread's final answers among its newest `entries` entries (1 when left out), oldest first: " +
				"`{ state, answers: [{ text, at, author }] }`.",
			parameters: obj({ thread: SessionId, entries: opt(int({ min: 1, max: ANSWER_ENTRIES_MAX })) }),
			structuredOutputSchema: ControlAnswer,
			scope: "main",
			replay: "safe",
			execute: async (args, _api, context) =>
				answered(
					await chord(
						async (ctx) => (await getThingWith(CrewControl, control, "use", ctx)).answers(args, ctx),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(CrewControl.name, "stop"),
			description: "Stops what a thread is doing now. Answers `{ stopped }`: false when nothing ran.",
			parameters: obj({ thread: SessionId }),
			structuredOutputSchema: obj({ stopped: bool() }),
			scope: "main",
			execute: async (args, _api, context) =>
				answered(
					await chord(
						async (ctx) => (await getThingWith(CrewControl, control, "use", ctx)).stop(args, ctx),
						context,
					),
				),
		}),
	];
}

/** The lead's tools over the crew's memory, in the same namespace. */
function memoryTools(memoryNow: () => CrewMemoryId | undefined) {
	const memory = () => {
		const now = memoryNow();
		if (now === undefined) throw invalid("args", "crew: the memory isn't there now: try again");
		return now;
	};
	return [
		defineTool({
			name: agentTool(CrewControl.name, "record"),
			description:
				"Records a `decision`, a `milestone` or something `learned` in the project's history, for good: `title` one " +
				"sentence, `why` the reasons and what was ruled out, `by` whose it is. A decision that changes an earlier one " +
				"names it in `replaces` (its id in brackets). Answers its `id`.",
			parameters: obj(RECORD_FIELDS),
			structuredOutputSchema: obj({ id: str() }),
			scope: "main",
			execute: async (args, api, context) =>
				answered(
					await chord(
						async (ctx) =>
							(await getThingWith(CrewMemory, memory(), "keep", ctx)).record(
								{ ...args, call: String(api.taskId) },
								ctx,
							),
						context,
					),
				),
		}),
		defineTool({
			name: agentTool(CrewControl.name, "edit_notes"),
			description:
				"Edits the project notes you see in your instructions: `edits` replace exact text, each `old` occurring exactly " +
				"once (an empty `new` deletes it); `append` adds at the end.",
			parameters: obj(NOTES_FIELDS),
			structuredOutputSchema: obj({ saved: bool() }),
			scope: "main",
			execute: async (args, _api, context) => {
				await chord(
					async (ctx) => (await getThingWith(CrewMemory, memory(), "keep", ctx)).editNotes(args, ctx),
					context,
				);
				return answered({ saved: true });
			},
		}),
		defineTool({
			name: agentTool(CrewControl.name, "recall"),
			description:
				"Searches the project's history, the newest first: decisions, milestones, what was learned, and every thread's " +
				"task (`started`) and reports (`finished`, `failed`, `stopped`). Every word of `query` must match; without one, " +
				"the newest. `before`: an entry's id, for older ones. `limit` 1 to 50, 20 when left out.",
			parameters: obj(RECALL_FIELDS),
			structuredOutputSchema: Recalled,
			scope: "main",
			replay: "safe",
			execute: async (args, _api, context) => {
				const { entries, more } = await chord(
					async (ctx) => (await getThingWith(CrewMemory, memory(), "read", ctx)).recall(args, ctx),
					context,
				);
				return answered({ entries: [...entries], more });
			},
		}),
	];
}
