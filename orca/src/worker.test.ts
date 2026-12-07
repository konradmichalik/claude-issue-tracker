// Runs the worker over a mock host, with the real bin/i of this repository against a temp project.
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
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

// The workspace.changed payload: the focused workspace with its branch and terminals.
const focusOn = (workspaceId: string, branch = 'main', terminals: { id: string }[] = []) =>
  ({ context: { workspaceId, branch, displayName: workspaceId, terminals } })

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
  assert.equal(issue.documentPath, '.issues/DEMO-1.md', 'tmpdir is a symlink on macOS, git reports the resolved path')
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

test('created and removed workspaces reload the board, focus changes only when a branch changed', async () => {
  const worker = await mountWorker(main, { host: host(tempProject()) })
  const reloads = () => worker.posts.filter(p => p.event === 'board.changed').length
  await worker.emit('workspace.created', { workspaceId: 'w-2', kind: 'worktree', path: '/sites/x', branch: 'feature/X' })
  await worker.emit('workspace.removed', { workspaceId: 'w-2', kind: 'worktree', path: '/sites/x' })
  assert.equal(reloads(), 2)
  await worker.emit('workspace.changed', focusOn('w-1', 'feature/DEMO-1'))
  await worker.emit('workspace.changed', focusOn('w-1', 'feature/DEMO-1'))
  await worker.emit('workspace.changed', { context: null })
  assert.equal(reloads(), 2, 'the first context and focus or terminal changes do not reload')
  await worker.emit('workspace.changed', focusOn('w-1', 'feature/DEMO-2'))
  assert.equal(reloads(), 3, 'a branch switch in a workspace does')
  await worker.deactivate()
})

test('focusing a workspace tells the panels its project, terminal changes in the same workspace do not', async () => {
  const worker = await mountWorker(main, { host: host(tempProject()) })
  const focus = () => worker.posts.filter(p => p.event === 'board.focus')
  assert.deepEqual(await worker.request('board.focused'), { projectId: null }, 'nothing focused yet')
  await worker.emit('workspace.changed', focusOn('w-main'))
  await worker.emit('workspace.changed', focusOn('w-main', 'main', [{ id: 't-1' }]))
  assert.deepEqual(focus().map(p => p.payload), [{ projectId: 'p1' }])
  assert.deepEqual(await worker.request('board.focused'), { projectId: 'p1' }, 'a panel opened later asks for it')
  await worker.deactivate()
})

test('a failed workspace lookup does not stick: the next focus on that workspace tries again', async () => {
  let fail = true
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'workspace.list': () => {
        if (fail) throw hostError('action_failed', 'Orca beschäftigt')
        return { workspaces: [{ id: 'w-main', kind: 'worktree', name: 'main', projectId: 'p1', path: '/x', branch: 'main', hostId: 'local' }], truncated: false }
      }
    })
  })
  await worker.emit('workspace.changed', focusOn('w-main'))
  assert.deepEqual(worker.posts.filter(p => p.event === 'board.focus'), [])
  fail = false
  await worker.emit('workspace.changed', focusOn('w-main'))
  assert.deepEqual(worker.posts.filter(p => p.event === 'board.focus').map(p => p.payload), [{ projectId: 'p1' }])
  await worker.deactivate()
})

test('removing the focused workspace forgets its project', async () => {
  const worker = await mountWorker(main, { host: host(tempProject()) })
  await worker.emit('workspace.changed', focusOn('w-main'))
  await worker.emit('workspace.removed', { workspaceId: 'w-main', kind: 'worktree', path: '/x' })
  assert.deepEqual(await worker.request('board.focused'), { projectId: null })
  await worker.deactivate()
})

test('board.sessions reports the agents with a terminal in the asked workspaces, with or without session', async () => {
  const worker = await mountWorker(main, {
    host: host(tempProject(), {
      'agents.list': (params: { workspaceId: string }) => {
        if (params.workspaceId === 'w-gone') throw hostError('action_failed', 'Workspace weg')
        return { agents: [
          { terminalId: 't-1', title: null, agent: 'claude', state: 'working', stateStartedAt: 0, sessionId: 's-1' },
          { terminalId: 't-2', title: null, agent: 'claude', state: 'done', stateStartedAt: 0, sessionId: null },
          { terminalId: null, title: null, agent: 'claude', state: 'done', stateStartedAt: 0, sessionId: 's-3' }
        ] }
      }
    })
  })
  const { agents } = await worker.request('board.sessions', { workspaceIds: ['w-1', 'w-gone'] })
  assert.deepEqual(agents, [
    { workspaceId: 'w-1', terminalId: 't-1', state: 'working', sessionId: 's-1' },
    { workspaceId: 'w-1', terminalId: 't-2', state: 'done', sessionId: null }
  ], 'a workspace that fails is skipped')
  await worker.deactivate()
})

test('focus-terminal focuses exactly that terminal', async () => {
  const focused: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), { 'terminal.focus': (params: unknown) => { focused.push(params); return { focused: true } } })
  })
  assert.deepEqual(await worker.request('board.act', { kind: 'focus-terminal', terminalId: 't-9' }), { ok: true })
  assert.deepEqual(focused, [{ terminalId: 't-9' }])
  await worker.deactivate()
})

test('focus-terminal says so when Orca could not bring the terminal forward', async () => {
  const worker = await mountWorker(main, { host: host(tempProject(), { 'terminal.focus': () => ({ focused: false }) }) })
  const answer = await worker.request('board.act', { kind: 'focus-terminal', terminalId: 't-9' })
  assert.equal(answer.ok, false)
  await worker.deactivate()
})

test('board.tracker runs bin/i query in the project and names its main workspace', async () => {
  const project = tempProject()
  const fakeBin = mkdtempSync(join(tmpdir(), 'fake-jira-'))
  writeFileSync(join(fakeBin, 'jira'), '#!/bin/sh\necho \'[{"key":"DEMO-7","fields":{"summary":"Im Sprint","status":{"name":"Offen"}}}]\'\n')
  chmodSync(join(fakeBin, 'jira'), 0o755)
  const path = process.env.PATH
  process.env.PATH = `${fakeBin}:${path}`
  try {
    const worker = await mountWorker(main, { host: host(project) })
    const answer = await worker.request('board.tracker', { projectId: 'p1' })
    assert.deepEqual(answer, { tickets: [{ key: 'DEMO-7', title: 'Im Sprint', status: 'Offen', url: null }], failed: [], truncated: false, workspaceId: 'w-main' })
    await worker.deactivate()
  } finally {
    process.env.PATH = path
  }
})

test('board.tracker refuses a project Orca does not list', async () => {
  const worker = await mountWorker(main, { host: host(tempProject()) })
  await assert.rejects(worker.request('board.tracker', { projectId: 'nope' }))
  await worker.deactivate()
})
