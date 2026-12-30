// What a project's row says of its crew: pure, over the crew's children.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ChildRow, SessionId } from "@earendil-works/pi-roam/v1";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { statusOf } from "../threads.ts";

const session = (id: string, attention: string, answeredAt: number, read?: number) =>
	({
		workspace: id,
		kind: SessionWorkspace.name,
		name: id,
		leaf: true,
		presence: {
			kind: "present",
			touchedAt: 1,
			attention,
			summary: { answeredAt },
			access: { private: false, count: 0, elevated: 0 },
			marks: read === undefined ? {} : { [ReadAt.name]: read },
		},
	}) as unknown as ChildRow;
const lead = "lead" as SessionId;
const status = (rows: ChildRow[], started: string[] = [], asking: string[] = []) =>
	statusOf(rows, lead, new Set(started), new Set(asking));

it("counts the threads by what they need, the lead's own work apart, its answers never", () => {
	const rows = [
		session("lead", "working", 9, 1),
		session("a", "working", 0),
		session("b", "working", 0),
		session("new", "none", 5),
		session("unread", "none", 5, 1),
		session("read", "none", 5, 5),
		session("broken", "failed", 0),
		session("asks", "working", 0),
	];
	assert.deepEqual(status(rows, ["a", "b", "new", "asks"], ["asks"]), {
		needsYou: 1,
		failed: 1,
		working: 2,
		review: 2,
		done: 1,
		leadWorks: true,
	});
});

it("counts the lead's own request and failure, and says nothing at rest", () => {
	assert.equal(status([session("lead", "working", 0)], [], ["lead"]).needsYou, 1);
	assert.equal(status([session("lead", "failed", 0)]).failed, 1);
	const { done, ...rest } = status([session("lead", "none", 5, 1), session("read", "none", 5, 5)]);
	assert.equal(done, 1);
	assert.deepEqual(rest, { needsYou: 0, failed: 0, working: 0, review: 0, leadWorks: false });
});
