import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { queryTargets, jiraTickets, githubTickets } from '../lib/query.js'

const bin = new URL('../bin/i', import.meta.url).pathname

test('targets come from the local documents: Jira projects by key prefix, GitHub only for the own repo', () => {
  const targets = queryTargets([
    { tracker: 'jira', key: 'NLD-115', url: 'https://acme.atlassian.net/browse/NLD-115' },
    { tracker: 'jira', key: 'NLD-7' },
    { tracker: 'jira', key: 'VBDI-1' },
    { tracker: 'github', key: 'GH-3', ref: 'owner/repo#3' },
    { tracker: 'github', key: 'GH-4', ref: 'owner/repo#4' },
    { tracker: 'none', key: 'notiz' },
    { tracker: 'github', key: 'GH-9' },
    { tracker: 'github', key: 'GH-5', ref: 'other/package#5' }
  ], 'Owner/Repo')
  assert.deepEqual(targets, {
    jira: [{ project: 'NLD', base: 'https://acme.atlassian.net' }, { project: 'VBDI', base: null }],
    github: true
  }, 'a document about another repository does not bring its issues along')
})

test('the own repository counts however a document spells it, and YAML quotes are dropped', () => {
  const targets = queryTargets([
    { tracker: 'github', ref: 'Owner/Repo#1' },
    { tracker: 'github', ref: '"owner/repo#2"' },
    { tracker: 'jira', key: 'NLD-1', url: '"https://acme.atlassian.net/browse/NLD-1"' },
    { tracker: '"jira"', key: '"VBDI-2"' }
  ], 'owner/repo')
  assert.deepEqual(targets, { jira: [{ project: 'NLD', base: 'https://acme.atlassian.net' }, { project: 'VBDI', base: null }], github: true })
})

test('without a GitHub origin no repository is asked', () => {
  assert.equal(queryTargets([{ tracker: 'github', ref: 'owner/repo#3' }], null).github, false)
})

test('a project key or repo that is not well-formed never becomes a target', () => {
  const targets = queryTargets([{ tracker: 'jira', key: 'nld-1; rm' }, { tracker: 'github', ref: 'a b/c#1' }], 'a b/c')
  assert.deepEqual(targets, { jira: [], github: false })
})

test('Jira tickets carry only key, title, status and a browse URL when the base is known', () => {
  const raw = [{ key: 'NLD-1', fields: { summary: 'Titel', status: { name: 'In Arbeit' }, assignee: { displayName: 'X' } } }]
  assert.deepEqual(jiraTickets(raw, 'https://acme.atlassian.net'), [{ key: 'NLD-1', title: 'Titel', status: 'In Arbeit', url: 'https://acme.atlassian.net/browse/NLD-1' }])
  assert.equal(jiraTickets(raw, null)[0].url, null)
})

test('GitHub issues become GH-<n> tickets', () => {
  assert.deepEqual(githubTickets([{ number: 5, title: 'T', url: 'https://github.com/o/r/issues/5' }]), [{ key: 'GH-5', title: 'T', status: 'open', url: 'https://github.com/o/r/issues/5' }])
})

// A project with documents, plus fake `jira` and `gh` binaries on PATH that log their arguments.
function setup({ jira = '[]', gh = '[]', fail = null, docs = true, emptySprint = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'i-query-'))
  const bins = join(dir, 'bin')
  mkdirSync(join(dir, '.issues'))
  mkdirSync(bins)
  if (docs) {
    writeFileSync(join(dir, '.issues', 'NLD-1.md'), '---\nkey: NLD-1\ntracker: jira\nurl: https://acme.atlassian.net/browse/NLD-1\n---\n')
    writeFileSync(join(dir, '.issues', 'GH-2.md'), '---\nkey: GH-2\ntracker: github\nref: owner/repo#2\n---\n')
    writeFileSync(join(dir, '.issues', 'GH-8.md'), '---\nkey: GH-8\ntracker: github\nref: other/package#8\n---\n')
  }
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
  spawnSync('git', ['remote', 'add', 'origin', 'git@github.com:owner/repo.git'], { cwd: dir })
  for (const [name, out] of [['jira', jira], ['gh', gh]]) {
    writeFileSync(join(dir, `${name}.json`), out)
    const body = fail === name ? 'echo "query rejected" >&2; exit 1'
      : emptySprint && name === 'jira' ? 'echo "No result found for given query in project \\"NLD\\"" >&2; exit 1'
        : `cat "${join(dir, `${name}.json`)}"`
    writeFileSync(join(bins, name), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${join(dir, `${name}.args`)}"\n${body}\n`)
    chmodSync(join(bins, name), 0o755)
  }
  const run = () => spawnSync('node', [bin, 'query'], { cwd: dir, encoding: 'utf-8', env: { ...process.env, PATH: `${bins}:${process.env.PATH}` } })
  const args = name => { try { return readFileSync(join(dir, `${name}.args`), 'utf-8').split('\n').slice(0, -1) } catch { return null } }
  return { run, args }
}

test('query lists the open sprint tickets and open GitHub issues of the project', () => {
  const { run, args } = setup({
    jira: JSON.stringify([{ key: 'NLD-9', fields: { summary: 'Sprint-Ticket', status: { name: 'Offen' } } }]),
    gh: JSON.stringify([{ number: 7, title: 'Offenes Issue', url: 'https://github.com/owner/repo/issues/7' }])
  })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    tickets: [
      { key: 'NLD-9', title: 'Sprint-Ticket', status: 'Offen', url: 'https://acme.atlassian.net/browse/NLD-9' },
      { key: 'GH-7', title: 'Offenes Issue', status: 'open', url: 'https://github.com/owner/repo/issues/7' }
    ],
    failed: [],
    truncated: false
  })
  assert.deepEqual(args('jira'), ['issue', 'list', '-p', 'NLD', '--jql', 'sprint in openSprints() AND statusCategory != Done', '--raw', '--paginate', '0:100'], 'the JQL reaches jira as one argument')
  assert.deepEqual(args('gh'), ['issue', 'list', '--repo', 'owner/repo', '--state', 'open', '--json', 'number,title,url', '--limit', '100'])
})

test('a full page of 100 marks the answer as truncated, for GitHub and for Jira', () => {
  const issues = Array.from({ length: 100 }, (_, n) => ({ number: n + 1, title: 'x', url: `https://github.com/owner/repo/issues/${n + 1}` }))
  assert.equal(JSON.parse(setup({ gh: JSON.stringify(issues) }).run().stdout).truncated, true)
  const sprint = Array.from({ length: 100 }, (_, n) => ({ key: `NLD-${n + 1}`, fields: { summary: 'x', status: { name: 'Offen' } } }))
  assert.equal(JSON.parse(setup({ jira: JSON.stringify(sprint) }).run().stdout).truncated, true)
})

test('a failed call skips that project, names it and keeps the others', () => {
  const gh = JSON.stringify([{ number: 7, title: 'Offenes Issue', url: 'https://github.com/owner/repo/issues/7' }])
  const result = setup({ fail: 'jira', gh }).run()
  assert.equal(result.status, 0, result.stderr)
  const answer = JSON.parse(result.stdout)
  assert.deepEqual(answer.tickets.map(t => t.key), ['GH-7'])
  assert.deepEqual(answer.failed, ['NLD'])
  assert.match(result.stderr, /NLD: .*query rejected/)
})

test('a failed GitHub call is named by its repository', () => {
  const result = setup({ fail: 'gh' }).run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout).failed, ['owner/repo'])
})

test('an empty sprint, which jira-cli reports as an error, is an empty list', () => {
  const result = setup({ emptySprint: true }).run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { tickets: [], failed: [], truncated: false })
})

test('a project without tracker documents answers empty without a network call', () => {
  const { run, args } = setup({ docs: false })
  const result = run()
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), { tickets: [], failed: [], truncated: false })
  assert.equal(args('jira'), null)
  assert.equal(args('gh'), null)
})
