import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const bin = new URL('../bin/i', import.meta.url).pathname
const fixture = readFileSync(new URL('./fixtures/issue.md', import.meta.url), 'utf-8')

function project() {
  const dir = mkdtempSync(join(tmpdir(), 'i-test-'))
  mkdirSync(join(dir, '.issues'))
  writeFileSync(join(dir, '.issues', 'PROJ-312.md'), fixture)
  return dir
}

const run = (cwd, ...args) => spawnSync('node', [bin, ...args], { cwd, encoding: 'utf-8' })

test('status prints the breadcrumb with its child lines and stops at the next item', () => {
  const out = run(project(), 'status').stdout
  assert.match(out, /🔖 Stand\n  - Erledigt: a\n  - Nächster Schritt: b tun/)
  assert.doesNotMatch(out, /Weiterer Eintrag/)
})

test('init creates .issues/.gitignore with *', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i-test-'))
  run(dir, 'init')
  assert.equal(readFileSync(join(dir, '.issues', '.gitignore'), 'utf-8'), '*\n')
})

test('post rejects a flag the tracker does not support before posting', () => {
  const dir = project()
  const result = run(dir, 'post', 'PROJ-312', '-f', join(dir, 'x.md'), '--close')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /--close gilt nur für GitHub/)
})

test('report-template accepts the english kind names and rejects unknown ones', () => {
  const dir = project()
  writeFileSync(join(dir, 'r.json'), '{"done":["a"]}')
  assert.match(run(dir, 'report-template', '--lang', 'en', '--kind', 'closing', '--json', join(dir, 'r.json')).stdout, /Resolution/)
  assert.equal(run(dir, 'report-template', '--kind', 'nope', '--json', join(dir, 'r.json')).status, 1)
})

test('GH-<n> resolves through the document ref for tracker operations, and fails clearly without one', () => {
  const dir = project()
  writeFileSync(join(dir, '.issues', 'GH-22.md'), '---\nkey: GH-22\nref: owner/repo#22\n---\n')
  mkdirSync(join(dir, '.issues', '.cache'))
  writeFileSync(join(dir, '.issues', '.cache', 'GH-22.json'), '{"attachments":[]}')
  assert.equal(run(dir, 'attach', 'GH-22', '--dest', join(dir, 'att')).status, 0)
  const missing = run(dir, 'attach', 'GH-99', '--dest', join(dir, 'att'))
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /Repo oder Host unbekannt/)
})

test('local operations work on a legacy GH-<n> document that has no ref', () => {
  const dir = project()
  writeFileSync(join(dir, '.issues', 'GH-22.md'), '---\nkey: GH-22\n---\n## Zusammenfassung\nx\n')
  assert.equal(run(dir, 'sessions', 'GH-22').status, 0)
  assert.equal(run(dir, 'set', 'GH-22', 'status=done').status, 0)
})

test('guard asks for every post and move, and lets only move --start through', () => {
  const decide = command => spawnSync('node', [bin, 'guard'], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf-8' }).stdout
  assert.match(decide('${CLAUDE_PLUGIN_ROOT}/bin/i post "PROJ-1" -f /tmp/x'), /"permissionDecision":"ask"/)
  assert.match(decide('"/p/bin/i" move PROJ-1 "In Arbeit"'), /"permissionDecision":"ask"/)
  assert.match(decide('echo x && /p/bin/i post PROJ-1 -f f'), /"ask"/)
  assert.equal(decide('/p/bin/i move PROJ-1 "In Arbeit" --start'), '')
  assert.equal(decide('/p/bin/i fetch PROJ-1'), '')
  assert.equal(decide('/p/bin/i move PROJ-1 x --start; /p/bin/i post PROJ-1 -f f') === '', false)
})

test('guard does not honor --start inside a comment, a quoted argument or after a line continuation', () => {
  const decide = command => spawnSync('node', [bin, 'guard'], { input: JSON.stringify({ tool_input: { command } }), encoding: 'utf-8' }).stdout
  assert.match(decide('/p/bin/i move PROJ-1 Done # --start'), /"ask"/)
  assert.match(decide('/p/bin/i move PROJ-1 "Done --start"'), /"ask"/)
  assert.match(decide('/p/bin/i \\\npost PROJ-1 -f f'), /"ask"/)
  assert.equal(decide('/p/bin/i move PROJ-1 "In Arbeit" --start'), '')
})


function fakeHome() {
  const home = mkdtempSync(join(tmpdir(), 'i-home-'))
  const projectDir = join(home, '.claude', 'projects', '-work-trees-proj-312')
  const sessionId = '491b05d1-aaaa-bbbb-cccc-000000000001'
  mkdirSync(join(projectDir, sessionId, 'subagents'), { recursive: true })
  const entry = (text, extra = {}) => JSON.stringify({ sessionId, cwd: "/work/trees/it's proj-312", timestamp: '2026-09-06T10:00:00Z', message: { content: text }, ...extra })
  writeFileSync(join(projectDir, `${sessionId}.jsonl`), [JSON.stringify({ type: 'summary' }), entry('arbeite an PROJ-312')].join('\n'))
  writeFileSync(join(projectDir, sessionId, 'subagents', 'agent-a1.jsonl'), entry('suche PROJ-312', { isSidechain: true, timestamp: '2026-09-06T10:05:00Z' }))
  return home
}

const runWithHome = (cwd, home, ...args) => spawnSync('node', [bin, ...args], { cwd, encoding: 'utf-8', env: { ...process.env, HOME: home } })

test('sessions prints the resume command in the start folder of each recorded session', () => {
  const out = runWithHome(project(), fakeHome(), 'sessions', 'PROJ-312').stdout
  assert.match(out, /2026-09-06 491b05d1 PROJ-312-sortierung/)
  assert.match(out, /cd '\/work\/trees\/it'\\''s proj-312' && claude --resume 491b05d1-aaaa-bbbb-cccc-000000000001/)
})

test('sessions says so when the transcript of a recorded session is gone', () => {
  const home = mkdtempSync(join(tmpdir(), 'i-home-'))
  assert.match(runWithHome(project(), home, 'sessions', 'PROJ-312').stdout, /Startordner unbekannt/)
})

test('recall lists a session once even when its subagents mention the key too', () => {
  const lines = runWithHome(project(), fakeHome(), 'recall', 'PROJ-312').stdout.trim().split('\n')
  assert.equal(lines.length, 1)
  assert.match(lines[0], /491b05d1.*arbeite an PROJ-312/)
})

test('sessions does not resolve a missing or too short session ID to some other transcript', () => {
  const dir = project()
  writeFileSync(join(dir, '.issues', 'PROJ-312.md'), fixture.replace('2026-09-06 491b05d1 PROJ-312-sortierung', '2026-09-06'))
  const out = runWithHome(dir, fakeHome(), 'sessions', 'PROJ-312').stdout
  assert.match(out, /Startordner unbekannt/)
  assert.doesNotMatch(out, /claude --resume/)
})

test('list --json prints every document as a row for the Orca panel', () => {
  const result = run(project(), 'list', '--json')
  assert.equal(result.status, 0)
  const out = JSON.parse(result.stdout)
  assert.equal(out.issues.length, 1)
  assert.equal(out.issues[0].key, 'PROJ-312')
  assert.equal(out.issues[0].merged, false, 'a temp dir without git has no merged branches')
})

test('list --json prints an empty list instead of the German hint when there are no documents', () => {
  const dir = mkdtempSync(join(tmpdir(), 'i-test-'))
  assert.deepEqual(JSON.parse(run(dir, 'list', '--json').stdout).issues, [])
})

// The plugin cache path can contain a space (a home folder like "/Users/Jane Doe"). Every hook
// command must then still reach its script instead of splitting into several shell words.
test('every hook command runs from a plugin root that contains a space', () => {
  const root = join(mkdtempSync(join(tmpdir(), 'i-hooks-')), 'plugin root')
  for (const dir of ['hooks', 'bin', 'lib']) cpSync(new URL(`../${dir}`, import.meta.url).pathname, join(root, dir), { recursive: true })
  const cwd = mkdtempSync(join(tmpdir(), 'i-hooks-cwd-'))
  const config = JSON.parse(readFileSync(new URL('../hooks/hooks.json', import.meta.url), 'utf-8'))
  const commands = Object.values(config.hooks).flat().flatMap(entry => entry.hooks.map(h => h.command))
  assert.equal(commands.length, 3)
  for (const command of commands) {
    const run = spawnSync('sh', ['-c', command], { cwd, input: '{}', encoding: 'utf-8', env: { ...process.env, CLAUDE_PLUGIN_ROOT: root } })
    assert.equal(run.status, 0, `${command}: ${run.stderr}`)
  }
})
