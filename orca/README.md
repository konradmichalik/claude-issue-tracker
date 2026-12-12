# Issue Board

Orca sidebar panel for the issue tracker: the local issue documents of all Orca projects as a list grouped by status, with a detail view and the agent state of the workspace each issue's branch is checked out in. Above the status groups, "Wartet auf dich" (all projects) and "Agent aktiv" (where an agent works or an answer is unread, following the filters) collect the issues that have an agent state; only those rows carry an icon. A row reads key, then agent state and status or else age, then the project; progress, parent and merge state are in the details. A waiting issue also stays in its status group, since its row on top only jumps to the agent.

A trusted worker (`src/worker.ts`) runs `bin/i list --json` in every local Orca project that has `.issues/`, using this repository's `bin/i` when loaded from the working copy, else the newest installed Claude Code plugin. `src/board.ts` joins the rows with Orca's workspaces: a live badge only appears on an exact, unambiguous branch match. The project filter follows the workspace focused in Orca's sidebar; choosing "Alle Projekte" by hand holds until the focus moves to another workspace or the panel opens again, and "Wartet auf dich" always lists every project. The link button next to the project field (following is on by default) turns the following off: the chosen project then stays put, also when the panel opens again, since the setting and the filter are kept across panel runs. Switched on again, the filter takes the project focused meanwhile, or "Alle Projekte" when the focused workspace has none. The filters take one row: project, follow, the filter button and reload. The filter button shows search and status in a second row; hiding it clears both, so no hidden filter narrows the list. Each session in the details shows its own agent state, matched by session id through `agents.list` for the workspaces that issue's sessions ran in: a session with a terminal focuses that terminal, a closed one is resumed. A session resumes in the workspace whose transcript folder under `~/.claude/projects` (or `$CLAUDE_CONFIG_DIR/projects`) holds it, because `claude --resume` finds a session only where it started and takes only the full id: the worker reads the file names of the project's workspace folders, which also resolves an id written short (8 characters) and a branch spelled differently. A session with a branch workspace but without a single matching transcript shows "Nicht auffindbar" and cannot be resumed. When an agent in the issue's workspace runs without a reported session id, the newest session jumps to that agent instead of resuming it a second time; while the agents load, the list shows a placeholder. Actions (open workspace, open document, jump to agent, focus terminal, resume session) go through the worker. It never writes a document. Its only tracker access is the read-only `bin/i query`, run once when a single project with documents is chosen (by hand, through the focus, or as the remembered project when the panel opens) and on the section's reload button, never on the agent-driven reloads: the folded section "Im Tracker offen" then lists that project's open sprint tickets and open issues of its own GitHub repository that have no document yet, and a click opens the project's workspace.

The worker needs `execution: trusted-worker` and the capabilities `workspace:read`, `agent:read`, `workspace:write` and `agent:launch`, so loading asks for approval: `orca plugin dev load . --json` prints the fingerprint to pass with `--approve`.

Orca transpiles the sources when the panel loads, so there is no build step. `orca plugin types .` (also run by `orca plugin dev watch`) writes the editor typings to `.orca/types/`, which `tsconfig.json` extends. The panel imports only `orca` and relative files; the worker may also import `node:*`.

## Develop

```sh
orca plugin validate .
orca plugin check .        # renders the panel once per scenario in src/panel.check.ts
orca plugin test .         # runs src/*.test.ts(x) with orca/testing
orca plugin dev watch .    # loads this folder into Orca, prints its logs and reloads; Ctrl-C unloads it
```

To type-check, TypeScript must be installed; `npx -p typescript tsc -p .` fetches it on the fly.

Plugin authoring reference: https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md
