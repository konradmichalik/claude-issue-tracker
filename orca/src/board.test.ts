import { assert, test } from 'orca/testing'
import { buildBoard, type Project, type Row, type Workspace } from './board'

const project: Project = { id: 'p1', name: 'kunde-shop', path: '/sites/kunde-shop' }
const main: Workspace = { id: 'w-main', projectId: 'p1', path: '/sites/kunde-shop', branch: 'main' }
const row = (over: Partial<Row> = {}): Row => ({
  file: 'DEMO-1.md', key: 'DEMO-1', title: 'Titel', status: 'in-progress', tracker: 'jira', url: null,
  branch: 'feature/DEMO-1', updated: '2026-12-01', progress: { checked: 0, total: 0 }, requirements: [],
  nextStep: null, finding: null, sessions: [], trackerStatus: null, parent: null, comment: null, merged: false,
  ...over
})

test('a document whose branch is checked out in a workspace of its project takes that agent state', () => {
  const ws: Workspace = { ...main, id: 'w-1', branch: 'feature/DEMO-1', status: { state: 'permission', unread: false } }
  const board = buildBoard([{ project, rows: [row()], dir: '/sites/kunde-shop/.issues' }], [main, ws])
  const [issue] = board.issues
  assert.equal(issue.live, 'waiting', 'permission means the agent needs a person')
  assert.equal(issue.workspaceId, 'w-1')
  assert.equal(issue.hasWorktree, true, 'the branch has a workspace of its own')
  assert.equal(issue.project, 'kunde-shop')
  assert.equal(issue.documentPath, '.issues/DEMO-1.md', 'editor.open takes a path inside the workspace')
  assert.equal(issue.documentWorkspaceId, 'w-main', 'the document lives in the main checkout')
})

test('working, unread and idle workspaces map to working, unread and no state', () => {
  const states = [
    [{ state: 'working', unread: false }, 'working'],
    [{ state: 'done', unread: true }, 'unread'],
    [{ state: 'done', unread: false }, undefined],
    [{ state: 'inactive', unread: false }, undefined]
  ] as const
  for (const [status, live] of states) {
    const ws: Workspace = { ...main, id: 'w-1', branch: 'feature/DEMO-1', status }
    assert.equal(buildBoard([{ project, rows: [row()], dir: '' }], [main, ws]).issues[0].live, live)
  }
})

test('without an exact branch match, or with two, a document has no state and opens the main checkout', () => {
  const other: Workspace = { ...main, id: 'w-x', branch: 'feature/DEMO-10', status: { state: 'working', unread: false } }
  const twice = [1, 2].map(n => ({ ...main, id: `w-${n}`, branch: 'feature/DEMO-1', status: { state: 'working' as const, unread: false } }))
  for (const workspaces of [[main, other], [main, ...twice]]) {
    const [issue] = buildBoard([{ project, rows: [row()], dir: '' }], workspaces).issues
    assert.equal(issue.live, undefined)
    assert.equal(issue.workspaceId, 'w-main')
    assert.equal(issue.hasWorktree, false, 'the main checkout is a fallback, not a worktree of the issue')
  }
})

test('an issue without agent state carries no undefined field, which Orca refuses as non-JSON', () => {
  const [issue] = buildBoard([{ project, rows: [row()], dir: '' }], [main]).issues
  const undefinedFields = Object.entries(issue).filter(([, value]) => value === undefined).map(([name]) => name)
  assert.deepEqual(undefinedFields, [])
})

test('a workspace of another project never lends its state', () => {
  const foreign: Workspace = { id: 'w-f', projectId: 'p2', path: '/sites/other', branch: 'feature/DEMO-1', status: { state: 'working', unread: false } }
  assert.equal(buildBoard([{ project, rows: [row()], dir: '' }], [main, foreign]).issues[0].live, undefined)
})

test('a project bin/i could not read is named, the others still show', () => {
  const broken: Project = { id: 'p2', name: 'kunde-portal', path: '/sites/kunde-portal' }
  const board = buildBoard([{ project, rows: [row()], dir: '' }, { project: broken, error: 'timeout' }], [main])
  assert.deepEqual(board.unreadable, ['kunde-portal'])
  assert.equal(board.issues.length, 1)
})

test('buildBoard gives each session the workspace of its own branch, or none when that branch has none', () => {
  const ws: Workspace = { ...main, id: 'w-1', branch: 'feature/DEMO-1' }
  const sessions = [{ date: '2026-11-01', id: 'a1', branch: 'main' }, { date: '2026-11-02', id: 'b2', branch: 'feature/DEMO-1' }, { date: '2026-11-03', id: 'c3', branch: 'feature/weg' }]
  const [issue] = buildBoard([{ project, rows: [row({ sessions })], dir: '' }], [main, ws]).issues
  assert.deepEqual(issue.sessions.map(s => s.workspaceId), ['w-main', 'w-1', null])
})

test('without a workspace at the project path the document has no workspace instead of a random worktree', () => {
  const other: Workspace = { ...main, id: 'w-x', path: '/sites/kunde-shop-feature', branch: 'feature/X' }
  const [issue] = buildBoard([{ project, rows: [row({ branch: null })], dir: '' }], [other]).issues
  assert.equal(issue.documentWorkspaceId, null)
  assert.equal(issue.workspaceId, null)
})

test('an issue carries the project id, since two projects can share a name', () => {
  assert.equal(buildBoard([{ project, rows: [row()], dir: '' }], [main]).issues[0].projectId, 'p1')
})

test('a document outside the main checkout has no path to open', () => {
  const [issue] = buildBoard([{ project, rows: [row()], dir: '/elsewhere/.issues' }], [main]).issues
  assert.equal(issue.documentPath, null)
})
