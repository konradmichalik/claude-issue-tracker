# Issue Board

Clickable mock of an Orca sidebar panel for the issue tracker: local issue documents of all Orca projects as a list grouped by status, with a detail view and a Jira filter (current sprint, assigned to me, JQL). It runs on invented data from `src/sample.ts`. Actions only name what the real panel would do. The real panel will read its rows from a worker that calls `bin/i` (see issue #15 for `bin/i query`).

Orca transpiles `src/panel.tsx` when the panel loads, so there is no build step: edit, save, and the panel reloads. `orca plugin types .` (also run by `orca plugin dev watch`) writes the editor typings to `.orca/types/`, which `tsconfig.json` extends. Import only `orca` and relative files.

## Develop

```sh
orca plugin validate .
orca plugin check .        # renders the panel once and reports errors with file:line
orca plugin test .         # runs src/panel.test.tsx with orca/testing
orca plugin dev watch .    # loads this folder into Orca, prints its logs and reloads; Ctrl-C unloads it
```

To type-check, TypeScript must be installed; `npx -p typescript tsc -p .` fetches it on the fly.

Plugin authoring reference: https://github.com/stablyai/orca/blob/main/docs/reference/plugin-authoring.md
