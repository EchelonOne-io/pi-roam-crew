// A thread's report in the lead's transcript: a card saying which thread and how it ended, the first lines of what it
// said, all of it on a press, and the way to the thread.

import { Button } from "@earendil-works/elanor-react";
import { useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext } from "react";
import type { ReportData } from "./contract.ts";
import styles from "./crew.module.css";
import { messages } from "./messages.ts";
import { OpenThread } from "./open-thread.ts";

const TITLES = { finished: "reportFinished", failed: "reportFailed", stopped: "reportStopped" } as const;

export function ReportBody({ entry }: EntryRendererProps<ReportData>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const openHere = useContext(OpenThread);
	const { thread, name, outcome, direct, text } = entry.data;
	return (
		<div className={styles.report} data-crew-report={thread} data-outcome={outcome}>
			<strong>{t(TITLES[outcome], name)}</strong>
			{direct ? <span className={styles.quiet}>{t("reportDirect")}</span> : null}
			<details className={styles.said}>
				<summary>{text.split("\n").find((line) => line.trim() !== "") ?? ""}</summary>
				<div className={styles.full}>{text}</div>
			</details>
			<Button
				hierarchy="tertiary"
				onClick={() =>
					openHere === undefined ? links.open({ kind: "workspace", workspace: thread }) : openHere(thread)
				}
			>
				{t("openThread")}
			</Button>
		</div>
	);
}
