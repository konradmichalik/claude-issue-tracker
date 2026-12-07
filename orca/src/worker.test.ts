// Runs the worker over a mock host, with the real bin/i of this repository against a temp project.
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

function tempProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'issue-board-'))
  mkdirSync(join(dir, '.issues'))
  writeFileSync(join(dir, '.issues', 'DEMO-1.md'), [
    '---', 'key: DEMO-1', 'title: Echtes Dokument', 'status: in-progress', 'tracker: jira',
    'branch: feature/DEMO-1', 'updated: 2026-12-01', '---', '', '## Anforderungen', '- [x] eins', '- [ ] zwei', ''
  ].join('\n'))
  return dir
}

function host(projectPath: string, extra: Record<string, unknown> = {}) {
  return mockHost({
    results: {
      'project.list': {
        projects: [
          { id: 'p1', name: 'kunde-shop', kind: 'git', hostId: 'local', path: projectPath },
          { id: 'p2', name: 'ohne-issues', kind: 'git', hostId: 'local', path: join(projectPath, 'missing') },
          { id: 'p3', name: 'remote', kind: 'git', hostId: 'ssh:box', path: projectPath }
        ],
        truncated: false
      },
      'workspace.list': {
        workspaces: [
          { id: 'w-main', kind: 'worktree', name: 'main', projectId: 'p1', path: projectPath, branch: 'main', hostId: 'local' },
          { id: 'w-1', kind: 'worktree', name: 'demo', projectId: 'p1', path: projectPath, branch: 'feature/DEMO-1', hostId: 'local', status: { state: 'working', unread: false, terminalCount: 1, lastActivityAt: null } }
        ],
        truncated: false
      },
      ...extra
    }
  })
}

test('board.load lists the documents of local projects with .issues and joins the agent state', async () => {
  const worker = await mountWorker(main, { host: host(tempProject()) })
  const board = await worker.request('board.load')
  assert.deepEqual(board.unreadable, [])
  assert.equal(board.issues.length, 1, 'projects without .issues and remote projects are skipped')
  const [issue] = board.issues
  assert.equal(issue.title, 'Echtes Dokument')
  assert.equal(issue.project, 'kunde-shop')
  assert.equal(issue.live, 'working')
  assert.deepEqual(issue.progress, { checked: 1, total: 2 })
  assert.deepEqual(worker.refusals, [])
  await worker.deactivate()
})

test('board.act opens a workspace and reports a host error instead of throwing', async () => {
  const opened: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'workspace.open': (params: unknown) => { opened.push(params); return { opened: true } },
      'agent.resume': () => { throw hostError('action_failed', 'Session unbekannt') }
    })
  })
  assert.deepEqual(await worker.request('board.act', { kind: 'open-workspace', workspaceId: 'w-1' }), { ok: true })
  assert.deepEqual(opened, [{ workspaceId: 'w-1' }])
  const failed = await worker.request('board.act', { kind: 'resume-session', workspaceId: 'w-1', sessionId: 'abc' })
  assert.equal(failed.ok, false)
  assert.match(String(failed.message), /Session unbekannt/)
  await worker.deactivate()
})

test('jump-to-agent focuses the terminal of an agent that is not done', async () => {
  const focused: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'agents.list': { agents: [
        { terminalId: 't-old', title: null, agent: 'claude', state: 'done', stateStartedAt: 0 },
        { terminalId: 't-live', title: null, agent: 'claude', state: 'waiting', stateStartedAt: 0 }
      ] },
      'terminal.focus': (params: unknown) => { focused.push(params); return { focused: true } }
    })
  })
  await worker.request('board.act', { kind: 'jump-to-agent', workspaceId: 'w-1' })
  assert.deepEqual(focused, [{ terminalId: 't-live' }])
  await worker.deactivate()
})

test('jump-to-agent prefers the agent that waits for a person over one that works', async () => {
  const focused: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'agents.list': { agents: [
        { terminalId: 't-work', title: null, agent: 'claude', state: 'working', stateStartedAt: 0 },
        { terminalId: 't-wait', title: null, agent: 'claude', state: 'blocked', stateStartedAt: 0 }
      ] },
      'terminal.focus': (params: unknown) => { focused.push(params); return { focused: true } }
    })
  })
  await worker.request('board.act', { kind: 'jump-to-agent', workspaceId: 'w-1' })
  assert.deepEqual(focused, [{ terminalId: 't-wait' }])
  await worker.deactivate()
})

test('resuming a session an Orca terminal already runs focuses that terminal', async () => {
  const focused: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'agent.resume': { terminalId: 't-running', started: false },
      'terminal.focus': (params: unknown) => { focused.push(params); return { focused: true } }
    })
  })
  assert.deepEqual(await worker.request('board.act', { kind: 'resume-session', workspaceId: 'w-1', sessionId: 'abc' }), { ok: true })
  assert.deepEqual(focused, [{ terminalId: 't-running' }])
  await worker.deactivate()
})
