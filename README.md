# Crew

One lead chat per project. You ask the lead; it hands work to threads and brings the results back. Each thread is a
real Pi session with its own chat, folder and terminals, listed beside the chat instead of in the sidebar.

## Install

```sh
pi-roam plugin install https://github.com/EchelonOne-io/pi-roam-crew
```

Or paste that address into **Plugins → Add plugin** in Pi Roam and click **Apply**. It works beside Agents Dock 0.4.0 or newer.

## Use it

- **Set it up:** a project's ⋯ menu, **Set up Crew…**. This makes a place named "<project> crew" with a lead in it,
  and opens the project on it. Your existing sessions stay where they are.
- **Ask the lead** for something. It starts a thread per job and tells you which.
- **Open a thread** from the list to follow it or write to it yourself. Back returns to the lead.
- **See it at a glance:** a project's row in the sidebar says under its name how many threads need you, failed, are
  working or are ready to review, also while the project is folded. While the lead itself
  works, it says so.
- **No project:** sessions outside every project are under one line below the projects. Press it to open or fold them; the
  one you have open still shows, and pinned ones stay in Pinned.
- **Put a thread away:** point at its row for **Archive** and **Delete** (always there on a phone). **Archived**, below the
  list, restores or deletes them. Deleting keeps the thread's worktree on disk and its reports in the history.
- **Turn it off:** the crew row's ⋯ menu, **Stop opening the project here…**. Nothing is deleted.

The list shows, in order: **Needs you** (a request waits for your answer), **Failed**, **Working**, **Review**
(finished, not opened since) and **Done**. Press **Review** or **Done** to fold it; the
thread you have open still shows.

## Memory

Each crew has a **Memory**, below the lead in the list. It outlives the lead's conversation, which Pi summarizes as it
grows.

- **Notes:** what is true now: the goal, what is going on, your preferences, facts. The lead keeps them; you can edit them
  too, at the same time.
- **Decisions:** what was decided, by whom and why. A decision that changes an earlier one replaces it; the old one stays
  in the history, struck through.
- **History:** decisions, milestones and lessons the lead records, and every thread's task and reports, which Crew records
  by itself. Search covers all of it.

The notes and the decisions in force go with every request to the lead and its threads: up to 12,000 characters of notes
and the 30 newest decisions. The lead looks the rest up when it needs it. Only the lead and people write; threads read.
Remove an entry with its bin. The memory is part of the crew: deleting the crew deletes it.

## How it works

- The lead is a manager: its instructions tell it to hand off every task, however small, and to do one itself only when
  you say so. It keeps full file and shell access, for plans and notes; nothing but its instructions stops it from more.
- A thread that edits works in a git worktree at `<repo>_worktrees/<name>` on branch `crew/<name>`, from the last
  commit. A read-only one works in the project's folder. Worktrees are made on this device only.
- Threads are made under the account of the person who set the crew up, so Pi checks that person's access to the
  machine.
- When a thread finishes, fails or is stopped, the lead gets one report. If you wrote to the thread yourself, the report
  follows after two quiet minutes. Reports survive restarts, and wait while the lead is archived.
- Only threads the lead started report to it. A session you move into the crew is listed and stays yours.

## Limits

- Crew never deletes a worktree a thread worked in. Agents Dock's settle does that, or `git worktree remove`.
- Agents Dock (0.4.0 or newer) never settles a lead by itself. Threads settle as any session does, and your own Archive,
  Delete and Settle still work on both.
- Opening a thread from Agents Dock or a link unfolds the crew's row in the sidebar until you reload. Folding it by hand
  once keeps it folded on that device.
- A catch-up reads a thread's newest 100 entries: after a very long gap an older answer can be missing from the report.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
PI_ROAM_BROWSER_TESTS=1 npm test   # also the whole app in Chrome
```

`engine.ts` has the server side (starting threads, reports, the memory's entries), `worker.ts` the agents' tools and instructions,
`crew-screen.tsx` and `memory-screen.tsx` the screens.
