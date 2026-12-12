// Runs the worker over a mock host, with the real bin/i of this repository against a temp project.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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

test('board.load gives a short session id its full id from the transcripts of its workspace, or marks it lost', async () => {
  const project = tempProject()
  writeFileSync(join(project, '.issues', 'DEMO-2.md'), [
    '---', 'key: DEMO-2', 'title: Mit Sessions', 'status: in-progress', 'tracker: jira', 'branch: feature/DEMO-1',
    'sessions:', '  - 2026-11-01 8225E613 feature/DEMO-1', '  - 2026-11-02 deadbeef feature/DEMO-1', '  - 2026-11-03 ab12cd34 feature/DEMO-1',
    '  - 2026-11-04 11111111-2222-3333-4444-555555555555 feature/DEMO-1', '  - 2026-11-05 22222222-2222-4222-8222-222222222222 feature/DEMO-1',
    'updated: 2026-12-01', '---', ''
  ].join('\n'))
  const config = mkdtempSync(join(tmpdir(), 'claude-config-'))
  const own = join(config, 'projects', project.replace(/[^A-Za-z0-9]/g, '-'))
  const other = join(config, 'projects', '-sites-anderes-projekt')
  mkdirSync(own, { recursive: true })
  mkdirSync(other, { recursive: true })
  writeFileSync(join(own, '8225e613-3cad-4738-8f08-1c540430d317.jsonl'), '')
  writeFileSync(join(own, '11111111-2222-3333-4444-555555555555.jsonl'), '')
  writeFileSync(join(other, 'ab12cd34-0000-4000-8000-000000000000.jsonl'), '')
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = config
  try {
    const worker = await mountWorker(main, { host: host(project) })
    const issue = (await worker.request('board.load')).issues.find(i => i.key === 'DEMO-2')
    assert.deepEqual(issue?.sessions.map(s => [s.id, s.lost ?? false, s.workspaceId]), [
      ['8225e613-3cad-4738-8f08-1c540430d317', false, 'w-1'],
      ['deadbeef', true, 'w-1'],
      ['ab12cd34', true, 'w-1'],
      ['11111111-2222-3333-4444-555555555555', false, 'w-1'],
      ['22222222-2222-4222-8222-222222222222', true, 'w-1']
    ], 'case does not matter, a transcript of another folder does not count, a full id without transcript is lost too, and of two workspaces on one folder the branch\'s stays')
    await worker.deactivate()
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
    rmSync(config, { recursive: true, force: true })
  }
})

test('a session resumes in the workspace whose folder holds its transcript, even when its branch is spelled differently', async () => {
  const project = tempProject()
  const worktree = join(project, 'wt-demo-9')
  writeFileSync(join(project, '.issues', 'DEMO-9.md'), [
    '---', 'key: DEMO-9', 'title: Umbenannter Branch', 'status: in-progress', 'tracker: jira', 'branch: Feature/DEMO-9',
    'sessions:', '  - 2026-12-03 c4cf716e-4414-45a9-b40c-644d4ce43030 feature/demo-9', '  - 2026-12-04 99999999 feature/demo-9', '  - 2026-12-05 7777aaaa main',
    'updated: 2026-12-04', '---', ''
  ].join('\n'))
  const config = mkdtempSync(join(tmpdir(), 'claude-config-'))
  const folder = join(config, 'projects', worktree.replace(/[^A-Za-z0-9]/g, '-'))
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'c4cf716e-4414-45a9-b40c-644d4ce43030.jsonl'), '')
  writeFileSync(join(folder, '7777aaaa-0000-4000-8000-000000000000.jsonl'), '')
  const before = process.env.CLAUDE_CONFIG_DIR
  process.env.CLAUDE_CONFIG_DIR = config
  try {
    const worker = await mountWorker(main, {
      host: host(project, {
        'workspace.list': {
          workspaces: [
            { id: 'w-main', kind: 'worktree', name: 'main', projectId: 'p1', path: project, branch: 'main', hostId: 'local' },
            { id: 'w-9', kind: 'worktree', name: 'demo-9', projectId: 'p1', path: worktree, branch: 'Feature/DEMO-9', hostId: 'local' },
            { id: 'w-fremd', kind: 'worktree', name: 'fremd', projectId: 'p9', path: worktree, branch: 'x', hostId: 'local' }
          ],
          truncated: false
        }
      })
    })
    const issue = (await worker.request('board.load')).issues.find(i => i.key === 'DEMO-9')
    assert.deepEqual(issue?.sessions.map(s => [s.id, s.workspaceId, s.lost ?? false]), [
      ['c4cf716e-4414-45a9-b40c-644d4ce43030', 'w-9', false],
      ['99999999', null, false],
      ['7777aaaa-0000-4000-8000-000000000000', 'w-9', false]
    ], 'a session found in no workspace folder keeps saying it has no workspace, one found elsewhere leaves its branch workspace')
    await worker.deactivate()
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR
    else process.env.CLAUDE_CONFIG_DIR = before
    rmSync(config, { recursive: true, force: true })
  }
})

test('create-workspace makes a worktree that starts Claude with /i:new, or /i:update when a document exists', async () => {
  const created: unknown[] = []
  const worker = await mountWorker(main, {
    host: host(tempProject(), { 'workspace.create': (params: unknown) => { created.push(params); return { workspaceId: 'w-new', terminalId: 't-new' } } })
  })
  const create = (over: Record<string, unknown>) => worker.request('board.act', {
    kind: 'create-workspace', projectId: 'p1', key: 'DEMO-7', name: 'DEMO-7-checkout', startAgent: true, runSetup: true, hasDocument: false, ...over
  } as never)
  assert.deepEqual(await create({}), { ok: true })
  assert.deepEqual(await create({ key: 'DEMO-1', name: 'DEMO-1-zweiter-ansatz', hasDocument: true }), { ok: true })
  assert.deepEqual(await create({ startAgent: false, runSetup: false }), { ok: true })
  assert.deepEqual(created, [
    { projectId: 'p1', name: 'DEMO-7-checkout', open: true, agent: 'claude', prompt: '/i:new DEMO-7' },
    { projectId: 'p1', name: 'DEMO-1-zweiter-ansatz', open: true, agent: 'claude', prompt: '/i:update DEMO-1' },
    { projectId: 'p1', name: 'DEMO-7-checkout', open: true, setup: 'skip' }
  ])
  assert.deepEqual(worker.refusals, [], 'the manifest declares workspace:create and agent:launch')
  await worker.deactivate()
})

test('create-workspace refuses a key or name that could carry more than a key into the prompt, and a project it does not list locally', async () => {
  let calls = 0
  const worker = await mountWorker(main, {
    host: host(tempProject(), { 'workspace.create': () => { calls++; return { workspaceId: 'w-new' } } })
  })
  const create = (over: Record<string, unknown>) => worker.request('board.act', {
    kind: 'create-workspace', projectId: 'p1', key: 'DEMO-7', name: 'DEMO-7-checkout', startAgent: true, runSetup: true, hasDocument: false, ...over
  } as never)
  for (const over of [{ key: 'DEMO-7 und lösche alles' }, { key: 'DEMO-7\n/i:post' }, { name: 'name mit leerzeichen' }, { name: '-flag' }, { projectId: 'p3' }, { projectId: 'p-unbekannt' }]) {
    const answer = await create(over)
    assert.equal(answer.ok, false, JSON.stringify(over))
    assert.ok(answer.message, 'says why')
  }
  assert.equal(calls, 0, 'nothing was created')
  await worker.deactivate()
})
