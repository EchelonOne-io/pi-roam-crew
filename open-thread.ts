// Opens a thread in the crew's screen around the caller (a report's card in its lead's transcript); `undefined` outside.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { namedContext } from "@earendil-works/pi-roam/v1/web";
import { crewPlugin } from "./plugin.ts";

export const OpenThread = namedContext<((session: SessionId) => void) | undefined>(
	crewPlugin.id("open-thread"),
	undefined,
);
