# `bin/i` reference

`bin/i` is the only thing in this project that talks to a tracker or parses
`.issues/` Markdown. The four commands call it internally via
`${CLAUDE_PLUGIN_ROOT}/bin/i`; the subcommands below are the subset worth
running yourself, from a terminal, without going through Claude Code at all.

## `bin/i list`

```bash
bin/i list
```

```text
KEY       STATUS       TRACKER  ANFORDERUNGEN  AKTUALISIERT
PROJ-312  in-progress  jira     2/5          2026-09-06
```

Every local issue, sorted by `updated`, newest first. No model turn, no
network call.

`bin/i list --json` prints `{ "dir", "issues": [...] }` instead, one row per
document for the Orca panel in `orca/`: frontmatter fields, requirements with
their checked state and `progress`, `nextStep` from the newest breadcrumb, the
newest `finding` that is not a breadcrumb, the parsed `sessions`, and from the sync cache `trackerStatus`,
`parent` and the newest `comment` (date and text, no author). `merged` is true
when the document's branch is merged into `origin/HEAD` (or `main` without a
remote HEAD) and has commits of its own: a branch whose tip lies on the base's
first-parent line, such as one just created or fast-forwarded, does not count.
It reads the local refs only and never fetches. Hand-written and older
documents are read leniently: YAML quotes around `title` are dropped, a missing
title comes from the `# KEY — Title` heading (else the key), a missing status
from a `**Status:**` line, and a missing `updated` from the file date.

## `bin/i query`

```bash
bin/i query
```

```json
{ "tickets": [{ "key": "PROJ-312", "title": "…", "status": "In Arbeit", "url": "https://…" }], "failed": [], "truncated": false }
```

The open tracker tickets of the project, for the Orca panel in `orca/`.
Read-only. Which trackers to ask comes from the local documents, there is no
project configuration:

- **Jira**: one call per project key found in the Jira documents (`NLD-115`
  gives `NLD`), limited to the unfinished tickets of the open sprint
  (`sprint in openSprints() AND statusCategory != Done`). It asks the site
  jira-cli is configured for, so documents from a second Jira site land in
  `failed` or match a project of the same key there. The URL
  is built from the `url:` of a document of that project, else `null`. An
  empty sprint is an empty list.
- **GitHub**: the project's own repository (its GitHub `origin`), once a
  GitHub document names it in `ref:`. All open issues, as `GH-<n>` with status
  `open`. A document about another repository does not bring that
  repository's issues along.

A Jira project shows up only once it has a document. Without such documents
the answer is empty and nothing goes over the network. Each call returns at
most 100 tickets; `truncated` is true when one of them hit that limit. The
output carries key, title, status and URL, no person fields. A call that
fails, such as a Jira project that no longer exists or a missing CLI, is
skipped: its project key or repository goes into `failed`, the CLI's error to
stderr, and the other projects are still listed.

## `bin/i status`

```bash
bin/i status
```

Prints the same compact block the `SessionStart` hook shows: active issue,
status, requirements checked/total, the last few lines of Zusammenfassung,
open questions, and the most recent breadcrumb. Silent, exit 0, if there's no
`.issues/` or no active issue — it runs in every project, not just ones using
this tracker.

## `bin/i doctor`

```bash
bin/i doctor
```

```text
node                       v26.5.0
git                        ok
curl (Redmine)             ok
jira-cli                   ok
gh (GitHub)                fehlt oder nicht authentifiziert (`gh auth status`)
confluence-cli (optional)  fehlt oder nicht konfiguriert
```

Checks every CLI dependency once and reports which trackers are actually
usable — worth running right after [installation](../README.md#-installation),
before finding out mid-`/i:new` instead. Reuses the same `jira me` / `gh auth
status` checks the commands themselves run before a fetch or post; see
[per-tracker requirements](trackers.md#per-tracker-requirements) for what each
line depends on.

## `bin/i active`

```bash
bin/i active
```

Just the resolved active issue, as JSON — the same resolution `/i:update` and
`/i:note` use when `ref` is omitted. Exits 1 with no output if none resolves.

## `bin/i ref`

```bash
bin/i ref 22
```

Shows what any input resolves to, without a network call. Useful for
checking a reference before running `/i:new` on it. Full resolution table:
[Trackers and ref resolution](trackers.md).

## `bin/i recall`

```bash
bin/i recall GH-101
```

Searches every local Claude Code transcript (`~/.claude/projects/**/*.jsonl`)
for the key and prints one hit per session (the earliest) with its date,
session, and a snippet of surrounding text. Subagent transcripts count toward
their parent session. For context that was discussed but never written into a
document.

## `bin/i sessions`

```bash
bin/i sessions PROJ-312
```

Lists the `sessions:` entries recorded for that issue, each followed by the
command that resumes it: `cd '<start folder>' && claude --resume <id>`. The
start folder comes from the session's transcript, because `claude --resume`
only finds a session from the folder it was started in (a worktree, for
example). Short IDs from older entries are resolved to the full ID. When no
transcript or more than one matches, the line says the start folder is unknown.

## `bin/i migrate-once`

```bash
bin/i migrate-once --scan ~/Sites            # dry run — always required first
bin/i migrate-once --scan ~/Sites --apply
```

One-time move from the pre-plugin `.claude/issues/` layout to `.issues/`,
across every project under `--scan`. `--scan` has no default — a command that
moves files across your projects gets no implicit scope. Dry run first,
always: it prints the plan without writing anything, so nothing on disk
changes until `--apply` is added.

<details>
<summary>What --apply actually does</summary>

For every `.claude/issues/` it finds:

- moves it to `.issues/` at the same project root
- adds `tracker`/`ref`/`url` to each document's frontmatter, derived from the
  existing key or a URL already in the document — never guessed from the
  project's own `origin` remote, since the two aren't always the same
  repository
- renames the legacy `issue:` field to `key:`
- appends `.issues/` to that project's own `.gitignore` (the directory also
  carries its own `.gitignore`, see `bin/i init`)
- writes a `.bak` next to every file it changes

Pre-frontmatter documents (an H1 heading plus `**Status:** …` lines) move
untouched — prepending a partial frontmatter block would leave them formally
migrated but headless.

</details>

## Internal — called by the four commands, not meant to run standalone

`init` (creates `.issues/` with its own `.gitignore`), `fetch <ref>`, `sync <ref>`
(keeps the previous cache as `<key>.prev.json`), `attach <ref> --dest <dir>`,
`post <ref> -f <file> [--close (GitHub)] [--state <state> (Jira)]`, `set <ref> <field>=<value>`,
`session-add <ref> <sessionId> <branch>`,
`report-template --lang <de|en> --kind <fortschritt|progress|abschluss|closing> --json <file>`, and `check-note`
(the `Stop` hook's own check). Each does exactly one thing for one command —
`/i:update`'s sync path and `/i:report`'s template rendering, for instance —
and none of them make sense run in isolation.
