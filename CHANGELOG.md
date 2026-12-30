# Changelog

## [0.7.0]

### Added

- Sessions of no project are in the sidebar under one line, **No project**, below the projects: folded at first, with
  their count and what they are doing.

## [0.6.0]

### Added

- Fold Review and Done in a crew's list. Each shows its count, and stays as you left it on this device, in every crew.

## [0.5.0]

### Changed

- The lead hands off every task, whatever its size, and only manages: it talks, plans, briefs threads and keeps the plan
  and the memory. It does a job itself only when you tell it to.

### Added

- "Lead working" under a project's name in the sidebar while the lead itself works.

### Fixed

- Reports reach a lead nobody has written to yet, instead of waiting for the first message to it.

## [0.4.0]

### Added

- Under a project's name in the sidebar, what its crew is doing: how many threads need you, failed, are working and are
  ready to review. It shows while the project is folded, and takes no room while nothing is going on.

### Changed

- The crew's own row no longer shows counts: the project's row above it does.

## [0.3.0]

### Added

- Archive or delete a thread from its row in the crew's list, and restore or delete one under Archived.

### Fixed

- The lead is told when a thread is archived or deleted while it works, instead of waiting for its report.
- Archiving or deleting the thread shown, from anywhere, brings the lead back in its place.

## [0.2.1]

### Fixed

- Agents Dock never settles a crew's lead by itself, whatever its pull request, issue or inactivity rules say. Needs
  Agents Dock 0.4.0.

## [0.2.0]

### Added

- A memory per crew: notes the lead and you both edit, decisions with their reasons, and a history of every task and
  report that you and the lead can search. The lead and its threads get the notes and current decisions with each request.

## [0.1.0]

### Added

- A lead chat per project that starts threads, each a real session, in a git worktree of its own where it edits.
- The project's view: the lead and its threads beside the session shown, as a sheet on a phone.
- Reports from threads to the lead, also after a restart or your own conversation with a thread.
