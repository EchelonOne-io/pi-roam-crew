// The crew's pure rules: slugs, when a thread has news, what a report says.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { newsOf, REPORT_MAX, reportBody, slugOf } from "../rules.ts";

const facts = (run: "idle" | "busy" | "failed" | "stopped", busy: number, answeredAt: number, touchedAt: number) => ({
	touchedAt: touchedAt as EpochMs,
	summary: { run, busy, answeredAt: answeredAt as EpochMs, main: ROOT_MAIN },
});

it("makes a slug git and the file system take", () => {
	assert.equal(slugOf("Fix: Checkout / Double-charge!"), "fix-checkout-double-charge");
	assert.equal(slugOf("../../etc"), "etc");
	assert.equal(slugOf("🚀"), "");
	assert.ok(!slugOf(`${"a".repeat(49)}-b`).endsWith("-"));
});

it("has news once per answer and once per failure, and none while it works", () => {
	assert.equal(newsOf(facts("idle", 0, 10, 5), { answered: 0, ended: 0 }), "finished");
	assert.equal(newsOf(facts("idle", 0, 10, 5), { answered: 10, ended: 0 }), undefined);
	assert.equal(newsOf(facts("busy", 1, 10, 5), { answered: 0, ended: 0 }), undefined);
	// Its main conversation rests while a subagent of it works.
	assert.equal(newsOf(facts("idle", 1, 10, 5), { answered: 0, ended: 0 }), undefined);
	assert.equal(newsOf(facts("failed", 0, 10, 7), { answered: 10, ended: 0 }), "failed");
	assert.equal(newsOf(facts("failed", 0, 10, 7), { answered: 10, ended: 7 }), undefined);
	// A second failure, after a new input.
	assert.equal(newsOf(facts("failed", 0, 10, 9), { answered: 10, ended: 7 }), "failed");
	assert.equal(newsOf(facts("idle", 0, 0, 5), { answered: 0, ended: 0 }), undefined);
});

it("says every answer since the last report, bounded, and what ended it", () => {
	assert.match(reportBody(["one", "two"], "finished", undefined), /one[\s\S]*two/);
	assert.match(reportBody([], "finished", undefined), /without a text answer/);
	assert.match(reportBody(["half"], "failed", "rate_limit"), /half[\s\S]*failed \(rate_limit\)/);
	assert.ok(reportBody(["x".repeat(REPORT_MAX * 2)], "finished", undefined).length < REPORT_MAX + 100);
});
