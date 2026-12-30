// Agents Dock settles sessions whose PR merged, whose issue closed or which rested too long: archived, or deleted. A
// crew's lead is none of those: it stays however long it rests and whatever branch its project is on. Agents Dock asks
// the plugins in its registry, found by its name (another repository's, so no import); where it isn't there, nothing asks.

import { type Ctx, type FacetSelf, type PiRoamPrincipal, plugin } from "@earendil-works/pi-roam/v1";
import { CrewEngine } from "./engine.ts";

type KeepsSession = (session: string, ctx: Ctx<PiRoamPrincipal>) => Promise<boolean>;
const KeptSessions = plugin("brandon.agents-dock").registry<KeepsSession, readonly KeepsSession[]>("kept-sessions", {
	version: 1,
});

export function keepLeads(self: FacetSelf): void {
	self.contribute(KeptSessions, async (session, ctx) => (await ctx.get(CrewEngine, {})).isLead({ session }, ctx));
}
