// The crew on the page: the project's view and the crew place's own (`crew-screen.tsx`), its row and the menu items in
// the coding app's sidebar, the setup question, and a thread's report in the lead's transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	GroupIcon,
	MenuBookIcon,
	pageHold,
	thingPage,
	workspacePage,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { Crew, CrewControl, CrewView, ProjectView, Report } from "./contract.ts";
import { crewRoute } from "./crew-route.ts";
import { CrewPlaceScreen, ProjectCrewScreen } from "./crew-screen.tsx";
import { CrewMemory, MemoryView as MemoryViewId } from "./memory-contract.ts";
import { MEMORY_READ, MemoryView } from "./memory-screen.tsx";
import { messages } from "./messages.ts";
import { NO_PROJECT } from "./no-project.tsx";
import { CREW_ROW, PROJECT_ROW, SET_UP } from "./rail.tsx";
import { ReportBody } from "./report.tsx";
import { SetUpHost } from "./set-up.tsx";
import { threadCompletion } from "./thread-command.tsx";

export default defineFacet((_host, self) => {
	workspacePage(self, Crew, {
		title: messages.message("crew"),
		icon: GroupIcon,
		views: [{ id: CrewView, title: messages.message("crewView"), component: CrewPlaceScreen, route: crewRoute }],
	});
	workspaceView(self, {
		id: ProjectView,
		title: messages.message("projectView"),
		component: ProjectCrewScreen,
		kinds: [Project],
		read: ["children"],
		route: crewRoute,
	});
	thingPage(self, CrewControl, {
		title: messages.message("controlTitle"),
		icon: GroupIcon,
		views: [],
		configuration: true,
	});
	thingPage(self, CrewMemory, {
		title: messages.message("memory"),
		icon: MenuBookIcon,
		views: [
			{
				id: MemoryViewId,
				title: messages.message("memory"),
				area: "main",
				component: MemoryView,
				read: MEMORY_READ,
			},
		],
		configuration: true,
	});
	self.contribute(CodingRailRows, [CREW_ROW, PROJECT_ROW]);
	self.contribute(CodingRailSections, [NO_PROJECT]);
	self.contribute(CodingRailActions, [SET_UP]);
	pageHold(self, SetUpHost);
	entryRenderer(self, Report, ReportBody);
	threadCompletion(self);
	self.contribute(Translations, messages.translations);
});
