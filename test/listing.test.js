import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { issueRow, mergedBranches } from '../lib/listing.js'

const fixture = readFileSync(new URL('./fixtures/issue.md', import.meta.url), 'utf-8')
const cache = {
  state: 'In Arbeit',
  parent: 'PROJ-300',
  comments: [
    { id: '1', author: 'Jemand', created: '2026-09-02T08:00:00.000+0200', body: 'Erster Kommentar' },
    { id: '2', author: 'Jemand', created: '2026-09-05T08:00:00.000+0200', body: 'Bitte auch Seite 4 prüfen' }
  ]
}

test('a row carries the frontmatter, requirements and progress of a document', () => {
  const row = issueRow({ file: 'PROJ-312.md', content: fixture })
  assert.equal(row.key, 'PROJ-312')
  assert.equal(row.title, 'Sortierung der Liste')
  assert.equal(row.status, 'in-progress')
  assert.equal(row.tracker, 'jira')
  assert.equal(row.branch, 'PROJ-312-sortierung')
  assert.equal(row.updated, '2026-09-06')
  assert.deepEqual(row.progress, { checked: 1, total: 2 })
  assert.deepEqual(row.requirements[0], { text: 'Sortierung greift auf jeder Seite', checked: true })
  assert.deepEqual(row.sessions, [{ date: '2026-09-06', id: '491b05d1', branch: 'PROJ-312-sortierung' }])
})

test('a row takes the next step from the last breadcrumb and the newest finding', () => {
  const row = issueRow({ file: 'PROJ-312.md', content: fixture })
  assert.equal(row.nextStep, 'b tun')
  assert.equal(row.finding, '2026-11-21 09:00 Weiterer Eintrag')
})

test('a row takes tracker state, parent and the newest comment from the cache, without its author', () => {
  const row = issueRow({ file: 'PROJ-312.md', content: fixture, cache })
  assert.equal(row.trackerStatus, 'In Arbeit')
  assert.equal(row.parent, 'PROJ-300')
  assert.deepEqual(row.comment, { date: '2026-09-05', text: 'Bitte auch Seite 4 prüfen' })
  assert.doesNotMatch(JSON.stringify(row), /Jemand/)
})

test('a row is merged only when its branch is among the merged branches', () => {
  assert.equal(issueRow({ file: 'PROJ-312.md', content: fixture, merged: new Set(['PROJ-312-sortierung']) }).merged, true)
  assert.equal(issueRow({ file: 'PROJ-312.md', content: fixture, merged: new Set(['other']) }).merged, false)
  assert.equal(issueRow({ file: 'PROJ-312.md', content: fixture }).merged, false)
})

test('a minimal document leaves the optional fields empty', () => {
  const row = issueRow({ file: 'topic.md', content: '---\ntitle: Nur ein Thema\nstatus: analysis\n---\n' })
  assert.equal(row.key, 'topic')
  assert.equal(row.nextStep, null)
  assert.equal(row.finding, null)
  assert.equal(row.comment, null)
  assert.deepEqual(row.sessions, [])
  assert.deepEqual(row.requirements, [])
})

test('a quoted title loses its YAML quotes, an escaped quote inside stays a quote', () => {
  const doc = title => `---\nkey: DEMO-1\ntitle: ${title}\n---\n`
  assert.equal(issueRow({ file: 'DEMO-1.md', content: doc('"[Bug] Formular \\"Kontakt\\" sendet nicht"') }).title, '[Bug] Formular "Kontakt" sendet nicht')
  assert.equal(issueRow({ file: 'DEMO-1.md', content: doc("'Seite des Kunden''s Shop'") }).title, "Seite des Kunden's Shop")
  assert.equal(issueRow({ file: 'DEMO-1.md', content: doc('Ohne "Quotes" am Rand') }).title, 'Ohne "Quotes" am Rand')
})

test('a document from before the frontmatter takes title and status from its heading and status line', () => {
  const content = '# DEMO-7 — Galerie im Header verlinken\n\n**Status:** analyse\n**Erstellt:** 2026-03-23\n\n## Problembeschreibung\n'
  const row = issueRow({ file: 'DEMO-7.md', content })
  assert.equal(row.key, 'DEMO-7')
  assert.equal(row.title, 'Galerie im Header verlinken')
  assert.equal(row.status, 'analyse')
})

test('updated falls back to the file date and is cut to the day', () => {
  assert.equal(issueRow({ file: 'X.md', content: '# X\n', modified: '2026-11-30' }).updated, '2026-11-30')
  assert.equal(issueRow({ file: 'X.md', content: '---\nupdated: 2026-10-01 14:30\n---\n', modified: '2026-11-30' }).updated, '2026-10-01')
})

test('frontmatter without a title takes the title from the heading', () => {
  const row = issueRow({ file: 'DEMO-8.md', content: '---\nkey: DEMO-8\nstatus: done\n---\n\n# DEMO-8: Cache leeren nach Deploy\n' })
  assert.equal(row.title, 'Cache leeren nach Deploy')
})

test('legacy status lines are read in their list and backtick variants', () => {
  for (const line of ['- **Status:** done', '- **Status**: `done`', '**Status:** `done`']) {
    assert.equal(issueRow({ file: 'X.md', content: `# X — T\n\n${line}\n` }).status, 'done', line)
  }
})

test('a document with neither a title nor a heading is titled by its key', () => {
  assert.equal(issueRow({ file: 'DEMO-9.md', content: '---\nkey: DEMO-9\nstatus: analysis\n---\n\nText\n' }).title, 'DEMO-9')
})

test('a branch merged with a merge commit counts as merged, a new branch without own commits does not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'merged-'))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], { cwd: dir, stdio: 'ignore' })
  const commit = name => { writeFileSync(join(dir, name), name); git('add', name); git('commit', '-m', name) }
  git('init', '-b', 'main')
  commit('a')
  git('branch', 'feature/neu')
  git('checkout', '-b', 'feature/fertig')
  commit('b')
  git('checkout', 'main')
  git('merge', '--no-ff', '-m', 'merge', 'feature/fertig')
  assert.deepEqual([...mergedBranches(dir)], ['feature/fertig'])
})

test('the last finding skips breadcrumbs, which /i:note also writes into Erkenntnisse', () => {
  const content = '---\nkey: X\n---\n\n## Erkenntnisse\n\n- 2026-12-01: Cache greift nicht bei Rollenwechsel\n- 2026-12-07 10:00 🔖 Zwischenstand\n  - Nächster Schritt: Test schreiben\n'
  const row = issueRow({ file: 'X.md', content })
  assert.equal(row.finding, '2026-12-01: Cache greift nicht bei Rollenwechsel')
  assert.equal(row.nextStep, 'Test schreiben')
})
