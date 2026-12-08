# Trackers and ref resolution

One input form for everything. `bin/i ref <input>` shows what any given input
resolves to without touching the network.

| Input | Tracker | Document |
| --- | --- | --- |
| (empty) | — | active issue: the document whose `branch:` field is the current branch, else the newest `in-progress` |
| `PROJ-312` | Jira | `PROJ-312.md` |
| `https://…atlassian.net/browse/X-1` | Jira | `X-1.md` |
| `https://github.com/o/r/issues/9` | GitHub | `GH-9.md` |
| `22` | GitHub, resolved via the `origin` remote | `GH-22.md` |
| `https://forge.typo3.org/issues/110434` | Redmine | `RM-110434.md` |
| free text | none — a regular, first-class case | `<slug>.md` |

> [!WARNING]
> A bare number always resolves as a GitHub issue in *this* project's `origin`
> remote — right if you're in the matching repo, silently wrong otherwise.
> Redmine has no bare-number form at all: an unqualified number never matches
> the Redmine pattern and falls through to the GitHub branch above instead of
> failing loudly. The full `forge.typo3.org/issues/…` URL is the only input
> that works for Redmine — there is no shorthand to fall back to.

An `origin` through an SSH host alias (`git@github-work:owner/repo.git`) counts as GitHub when `ssh -G <alias>` resolves the alias to `github.com`. `ssh -G` only reads the SSH configuration and does not connect.

`GH-` and `RM-` are deliberate prefixes, not the bare issue number: filenames
stay greppable across tools that don't know the tracker (`bin/i recall GH-101`
finds it in a Claude Code transcript; a bare `101` would match too much).

```bash
bin/i ref 22
```

<details>
<summary>Output</summary>

```json
{
  "tracker": "github",
  "key": "GH-22",
  "ref": "konradmichalik/revkit#22",
  "url": "https://github.com/konradmichalik/revkit/issues/22",
  "filename": "GH-22.md",
  "owner": "konradmichalik",
  "repo": "revkit",
  "number": 22
}
```

</details>

## Per-tracker requirements

> [!IMPORTANT]
> Missing a tracker's CLI does not abort `/i:new` — it reports the gap once
> and continues with whatever text you supplied. Check all of the below at
> once with [`bin/i doctor`](cli-reference.md#bini-doctor).

- **Jira** — [jira-cli](https://github.com/ankitpokhrel/jira-cli), authenticated (`jira me`).
  [`bin/i query`](cli-reference.md#bini-query) lists the open sprint per Jira
  project found in the local documents.
- **GitHub** — [gh](https://cli.github.com/), authenticated (`gh auth status`).
  `bin/i query` lists the open issues of the project's own repository once a
  GitHub document names it.
- **Redmine** — `curl` only; read-only, no comment posting. Redmine hosts
  default to `forge.typo3.org`. Additional hosts go in
  `~/.config/i/trackers.json`:

  ```json
  { "redmineHosts": ["forge.typo3.org", "bugs.your-project.org"] }
  ```

- **Confluence** (optional) — [confluence-cli](https://github.com/pchuri/confluence-cli),
  for pages linked from a Jira ticket. `export CONFLUENCE_READ_ONLY=true` is
  recommended; nothing here ever writes to Confluence.

## Attachment credentials (Jira only)

`/i:new` downloads images and PDFs so they can actually be evaluated as
requirements. Authentication goes through `~/.netrc`, keeping the API token
out of command lines, environment variables, and config files:

```text
machine your-site.atlassian.net
  login you@example.com
  password <atlassian-api-token>
```

```bash
chmod 600 ~/.netrc
```

Without this entry, attachments are listed but not downloaded, and you're
asked to paste images into the chat instead.
