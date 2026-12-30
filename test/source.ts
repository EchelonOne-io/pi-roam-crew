// The plugin as a Pi runs it: a copy without `node_modules`. Beside its own copy of Pi Roam the build takes another
// plugin's contract (`/v1/sessions`) for a package's inner file and refuses it.
import { copyFile, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** `directMs`: how long a person's own conversation with a thread rests before its report, in place of two minutes. */
export async function pluginCopy(directMs?: number): Promise<string> {
	const source = await mkdtemp(join(tmpdir(), "crew-plugin-"));
	for (const name of await readdir(ROOT))
		if (/\.(tsx?|json|css)$/.test(name)) await copyFile(join(ROOT, name), join(source, name));
	if (directMs !== undefined) {
		const rules = join(source, "rules.ts");
		const text = await readFile(rules, "utf8");
		if (!text.includes("DIRECT_MS = 120_000")) throw new Error("rules.ts: DIRECT_MS moved");
		await writeFile(rules, text.replace("DIRECT_MS = 120_000", `DIRECT_MS = ${directMs}`));
	}
	return source;
}

/** `errors` but the one note a server without Agents Dock makes: nobody there asks which sessions to keep. */
export function unexpected(errors: readonly unknown[]): readonly unknown[] {
	return errors.filter((each) => {
		const { error } = each as { error?: { kind?: string; registry?: string } };
		return !(error?.kind === "registry_undeclared" && error.registry === "brandon.agents-dock.kept-sessions");
	});
}
