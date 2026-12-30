// Worktrees over a real repository: beside it, from its last commit, a second name when one is taken, kept when a
// start repeats, taken back only when clean.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { dropWorktree, makeWorktree, planWorktree } from "../worktree.ts";

let top: string;
let repo: string;
const git = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" });
beforeEach(() => {
	top = realpathSync(mkdtempSync(join(tmpdir(), "crew-git-")));
	repo = join(top, "shop");
	mkdirSync(join(repo, "app"), { recursive: true });
	git("init", "-q", "-b", "main");
	git("config", "user.email", "t@example.com");
	git("config", "user.name", "T");
	writeFileSync(join(repo, "app", "a.txt"), "a");
	git("add", ".");
	git("commit", "-qm", "first");
});
afterEach(() => rmSync(top, { recursive: true, force: true }));

it("makes one beside the repository, at the project's own folder in it, and repeats safely", async () => {
	const plan = await planWorktree(join(repo, "app"), "fix-it");
	assert.equal(plan.path, join(top, "shop_worktrees", "fix-it"));
	assert.equal(plan.folder, join(plan.path, "app"));
	await makeWorktree(plan);
	await makeWorktree(plan);
	assert.ok(existsSync(join(plan.folder, "a.txt")));
	const next = await planWorktree(repo, "fix-it");
	assert.equal(next.branch, "crew/fix-it-2");
});

it("takes back a clean one, never one with changes", async () => {
	const plan = await planWorktree(repo, "gone");
	await makeWorktree(plan);
	await dropWorktree(plan);
	assert.ok(!existsSync(plan.path));
	const kept = await planWorktree(repo, "kept");
	await makeWorktree(kept);
	writeFileSync(join(kept.path, "new.txt"), "work");
	await assert.rejects(dropWorktree(kept));
	assert.ok(existsSync(join(kept.path, "new.txt")));
});

it("refuses a folder in no repository", async () => {
	await assert.rejects(planWorktree(top, "x"), /worktree: false/);
});
