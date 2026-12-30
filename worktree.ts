// Git worktrees on this device, one per thread that edits. Git runs with argument arrays, never a shell; a branch and a
// folder come from a slug, never from the agent's text.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** What git says in folder `cwd`; a failure throws git's own words. */
async function git(cwd: string, ...args: string[]): Promise<string> {
	try {
		return (await run("git", args, { cwd, timeout: 120_000, maxBuffer: 8 * 1024 * 1024 })).stdout.trim();
	} catch (error) {
		const said = (error as { stderr?: string }).stderr?.trim();
		throw new Error(said || (error as Error).message);
	}
}

/** Where a thread will work. */
export type Plan = { readonly root: string; readonly path: string; readonly branch: string; readonly folder: string };

/** Plans a free worktree for `slug` beside the repository of `folder`; changes nothing. */
export async function planWorktree(folder: string, slug: string): Promise<Plan> {
	const at = await realpath(folder);
	let root: string;
	try {
		root = await realpath(await git(at, "rev-parse", "--show-toplevel"));
		await git(at, "rev-parse", "--verify", "HEAD");
	} catch {
		throw new Error(
			`${folder} is not in a git repository with a commit, so it has no worktrees: use worktree: false`,
		);
	}
	const places = join(dirname(root), `${basename(root)}_worktrees`);
	for (let n = 1; n < 100; n++) {
		const name = n === 1 ? slug : `${slug}-${n}`;
		const path = join(places, name);
		const branch = `crew/${name}`;
		if (existsSync(path) || (await branchExists(root, branch))) continue;
		// A project in a folder of its repository keeps working in that folder.
		return { root, path, branch, folder: join(path, relative(root, at)) };
	}
	throw new Error(`no free worktree name for ${slug}`);
}

async function branchExists(root: string, branch: string): Promise<boolean> {
	try {
		await git(root, "show-ref", "--verify", "--quiet", `refs/heads/${branch}`);
		return true;
	} catch {
		return false;
	}
}

/** Makes `plan`'s worktree; one already there (a start cut off after it) is kept. */
export async function makeWorktree({ root, path, branch }: Omit<Plan, "folder">): Promise<void> {
	if (existsSync(path)) {
		if ((await git(path, "branch", "--show-current")) === branch) return;
		throw new Error(`${path} exists already`);
	}
	if (await branchExists(root, branch)) await git(root, "worktree", "add", path, branch);
	else await git(root, "worktree", "add", "-b", branch, path, "HEAD");
}

/** Takes back a worktree nothing worked in: git refuses it when it holds changes, and that stands. */
export async function dropWorktree({ root, path, branch }: Omit<Plan, "folder">): Promise<void> {
	await git(root, "worktree", "remove", path);
	await git(root, "branch", "-d", branch);
}
