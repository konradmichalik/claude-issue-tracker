// The plugin's worker: reads every local Orca project's `.issues/` through `bin/i list --json` and
// joins the rows with the workspaces' agent state. It never writes a document; the only tracker
// access is the read-only `bin/i query` for the project the panel asks about. To resume a session it
// reads the file names of the Claude transcripts of the project's workspaces, never their contents.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildBoard, type Board, type Project, type ProjectResult, type Row, type Session, type Workspace } from './board'
import type { BoardAction, SessionAgent, TrackerAnswer } from './protocol'

const TIMEOUT_MS = 5000
// bin/i query asks the tracker projects one after another, each with its own 30 s limit. The panel
// waits at most 120 s (Orca's maximum), so the query stops shortly before.
const QUERY_TIMEOUT_MS = 110000
const PARALLEL = 4

// This repository's own bin/i while the plugin is loaded from the working copy, else the newest
// installed version of the Claude Code plugin.
function findBin(): string | null {
  const local = fileURLToPath(new URL('../../bin/i', import.meta.url))
  if (existsSync(local)) return local
  const cache = join(homedir(), '.claude', 'plugins', 'cache', 'issue-tracker', 'i')
  let versions: string[] = []
  try { versions = readdirSync(cache) } catch { return null }
  const newest = versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map(v => join(cache, v, 'bin', 'i'))
    .find(p => existsSync(p))
  return newest ?? null
}

// Orca may run the worker on Electron's Node; ELECTRON_RUN_AS_NODE makes that binary behave as
// node and is ignored by a plain node.
function runBin(bin: string, args: string[], cwd: string, timeout: number): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      [bin, ...args],
      { cwd, timeout, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
      (error, stdout) => (error ? reject(error) : resolve(stdout))
    )
  })
}

async function listProject(bin: string, project: Project): Promise<ProjectResult> {
  let stdout: string
  try {
    stdout = await runBin(bin, ['list', '--json'], project.path, TIMEOUT_MS)
  } catch (error) {
    return { project, error: (error as Error).message }
  }
  try {
    const out = JSON.parse(stdout) as { dir: string; issues: Row[] }
    return { project, rows: out.issues, dir: inProjectPath(project.path, out.dir) }
  } catch {
    return { project, error: 'bin/i lieferte kein JSON, die installierte Version kennt list --json vermutlich noch nicht' }
  }
}

async function queryTracker(orca: OrcaWorkerApi, projectId: string): Promise<TrackerAnswer> {
  const bin = findBin()
  if (!bin) throw new Error('bin/i nicht gefunden')
  const { projects } = await orca.host.call('project.list', {})
  const project = projects.find(p => p.id === projectId && p.hostId === 'local')
  if (!project) throw new Error('Projekt nicht gefunden')
  let stdout: string
  try {
    stdout = await runBin(bin, ['query'], project.path, QUERY_TIMEOUT_MS)
  } catch (error) {
    const failure = error as Error & { killed?: boolean; stderr?: string }
    if (failure.killed) throw new Error(`keine Antwort nach ${QUERY_TIMEOUT_MS / 1000} s`)
    // An installed bin/i older than `query` answers with its usage line.
    if (/^Nutzung: i </m.test(String(failure.stderr))) throw new Error('die installierte Version von bin/i kennt query noch nicht')
    throw new Error(String(failure.stderr || failure.message).trim())
  }
  let answer: Omit<TrackerAnswer, 'workspaceId'>
  try {
    answer = JSON.parse(stdout)
  } catch {
    throw new Error('bin/i lieferte kein JSON, die installierte Version kennt query vermutlich noch nicht')
  }
  const { workspaces } = await orca.host.call('workspace.list', {})
  const main = workspaces.find(w => w.projectId === projectId && w.path === project.path)
  return { ...answer, workspaceId: main?.id ?? null }
}

// git reports resolved paths (/private/var for /var on macOS); Orca keeps the path as registered,
// and the document path is made relative to that.
function inProjectPath(projectPath: string, dir: string): string {
  let real: string
  try { real = realpathSync(projectPath) } catch { return dir }
  return dir.startsWith(`${real}/`) ? `${projectPath}${dir.slice(real.length)}` : dir
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += size) results.push(...await Promise.all(items.slice(i, i + size).map(run)))
  return results
}

// Claude keeps a folder's transcripts in projects/<folder path, each non-alphanumeric as "-">,
// and `claude --resume` finds a session only from that folder.
function transcriptIds(workspacePath: string): string[] {
  const root = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'projects')
  try {
    return readdirSync(join(root, workspacePath.replace(/[^A-Za-z0-9]/g, '-')))
      .filter(f => f.endsWith('.jsonl')).map(f => f.slice(0, -'.jsonl'.length))
  } catch {
    return []
  }
}

// Documents may hold an 8-character id and a branch spelled unlike the workspace's, so every
// workspace folder of the project is searched. No single hit: Claude deleted the transcript.
function withFullSessionIds(board: Board, workspaces: Workspace[]): Board {
  const ids = new Map<string, string[]>()
  const idsOf = (w: Workspace) => {
    if (!ids.has(w.id)) ids.set(w.id, transcriptIds(w.path))
    return ids.get(w.id)!
  }
  const full = (projectId: string) => (s: Session): Session => {
    const prefix = s.id.toLowerCase()
    const hits = /^[0-9a-f-]{8,}$/.test(prefix)
      ? workspaces.filter(w => w.projectId === projectId)
        .flatMap(w => idsOf(w).filter(id => id.startsWith(prefix)).map(id => ({ id, workspaceId: w.id })))
      : []
    // Two workspaces on one folder see the same transcript: then the branch's workspace wins.
    if (new Set(hits.map(h => h.id)).size === 1) return { ...s, ...(hits.find(h => h.workspaceId === s.workspaceId) ?? hits[0]) }
    return s.workspaceId ? { ...s, lost: true } : s
  }
  return { ...board, issues: board.issues.map(i => ({ ...i, sessions: i.sessions.map(full(i.projectId)) })) }
}

async function loadBoard(orca: OrcaWorkerApi) {
  const bin = findBin()
  const { projects } = await orca.host.call('project.list', {})
  const local = projects.filter(p => p.hostId === 'local' && p.kind === 'git' && !p.hidden && existsSync(join(p.path, '.issues')))
  const results = bin
    ? await inBatches(local, PARALLEL, p => listProject(bin, { id: p.id, name: p.name, path: p.path }))
    : local.map(p => ({ project: { id: p.id, name: p.name, path: p.path }, error: 'bin/i nicht gefunden' }))
  const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
  return withFullSessionIds(buildBoard(results, workspaces as Workspace[]), workspaces as Workspace[])
}

async function jumpToAgent(orca: OrcaWorkerApi, workspaceId: string) {
  const { agents } = await orca.host.call('agents.list', { workspaceId })
  // The one that needs a person first: the board lists the workspace under "wartet auf dich".
  const agent = agents.find(a => a.terminalId && (a.state === 'waiting' || a.state === 'blocked'))
    ?? agents.find(a => a.terminalId && a.state !== 'done')
    ?? agents.find(a => a.terminalId)
  if (agent?.terminalId) await orca.host.call('terminal.focus', { terminalId: agent.terminalId })
  else await orca.host.call('workspace.open', { workspaceId })
}

// An Orca terminal that already runs the session is not started twice, so it is brought forward.
async function resume(orca: OrcaWorkerApi, workspaceId: string, sessionId: string) {
  const { started, terminalId } = await orca.host.call('agent.resume', { workspaceId, agent: 'claude', sessionId })
  if (!started) await orca.host.call('terminal.focus', { terminalId })
}

// The key goes into the agent's first prompt, so only the shape of a tracker key or a local slug
// gets through: no space or line break that could carry text beyond the key.
const TICKET_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const WORKSPACE_NAME = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,99}$/

async function createWorkspace(orca: OrcaWorkerApi, action: Extract<BoardAction, { kind: 'create-workspace' }>) {
  if (!TICKET_KEY.test(action.key)) throw new Error('Der Ticket-Schlüssel hat eine unerwartete Form.')
  if (!WORKSPACE_NAME.test(action.name)) throw new Error('Name: nur Buchstaben, Ziffern, Punkt, Bindestrich, Unterstrich und Schrägstrich, beginnend mit Buchstabe oder Ziffer.')
  const { projects } = await orca.host.call('project.list', {})
  const project = projects.find(p => p.id === action.projectId && p.hostId === 'local' && p.kind === 'git')
  if (!project) throw new Error('Projekt nicht gefunden')
  await orca.host.call('workspace.create', {
    projectId: project.id,
    name: action.name,
    open: true,
    ...(action.runSetup ? {} : { setup: 'skip' as const }),
    ...(action.startAgent ? { agent: 'claude', prompt: `/i:${action.hasDocument ? 'update' : 'new'} ${action.key}` } : {})
  })
}

// A workspace removed meanwhile is skipped: its sessions then show as not open.
async function sessionAgents(orca: OrcaWorkerApi, workspaceIds: string[]): Promise<SessionAgent[]> {
  const lists = await Promise.all(workspaceIds.map(async workspaceId => {
    try {
      const { agents } = await orca.host.call('agents.list', { workspaceId })
      return agents.flatMap(a => (a.terminalId ? [{ workspaceId, terminalId: a.terminalId, state: a.state, sessionId: a.sessionId ?? null }] : []))
    } catch {
      return []
    }
  }))
  return lists.flat()
}

async function act(orca: OrcaWorkerApi, action: BoardAction) {
  switch (action.kind) {
    case 'open-workspace': return orca.host.call('workspace.open', { workspaceId: action.workspaceId })
    case 'open-document': return orca.host.call('editor.open', { workspaceId: action.workspaceId, path: action.path })
    case 'jump-to-agent': return jumpToAgent(orca, action.workspaceId)
    case 'resume-session': return resume(orca, action.workspaceId, action.sessionId)
    case 'create-workspace': return createWorkspace(orca, action)
    case 'focus-terminal': {
      const { focused } = await orca.host.call('terminal.focus', { terminalId: action.terminalId })
      if (!focused) throw new Error('Das Terminal ließ sich nicht in den Vordergrund holen.')
      return
    }
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('board.load', () => loadBoard(orca))
  orca.panels.handle('board.tracker', ({ projectId }) => queryTracker(orca, projectId))
  orca.panels.handle('board.sessions', async ({ workspaceIds }) => ({ agents: await sessionAgents(orca, workspaceIds) }))
  orca.panels.handle('board.act', async action => {
    try {
      await act(orca, action)
      return { ok: true }
    } catch (error) {
      orca.log(`board.act ${action.kind}: ${(error as Error).message}`)
      return { ok: false, message: (error as Error).message }
    }
  })
  const branches = new Map<string, string>()
  let focusedWorkspace: string | null = null
  let focusedProject: string | null = null
  const changed = () => orca.panels.post('board.changed', {})
  orca.events.on('agent.status.changed', changed)
  orca.events.on('workspace.created', changed)
  orca.events.on('workspace.removed', ({ workspaceId, workspaceListId }) => {
    const id = workspaceListId ?? workspaceId
    branches.delete(id)
    if (id === focusedWorkspace) { focusedWorkspace = null; focusedProject = null }
    changed()
  })
  orca.panels.handle('board.focused', () => ({ projectId: focusedProject }))
  // workspace.changed fires on every focus switch and terminal change, and only for the focused
  // workspace; only a branch switch moves a badge, and each reload runs bin/i in every project.
  orca.events.on('workspace.changed', async ({ context }) => {
    if (!context?.workspaceId) return
    const before = branches.get(context.workspaceId)
    branches.set(context.workspaceId, context.branch)
    if (before !== undefined && before !== context.branch) changed()
    const id = context.workspaceId
    if (id === focusedWorkspace) return
    focusedWorkspace = id
    try {
      const { workspaces } = await orca.host.call('workspace.list', {})
      // A quicker later focus change has already answered; this one would be stale.
      if (focusedWorkspace !== id) return
      focusedProject = workspaces.find(w => w.id === id)?.projectId ?? null
      orca.panels.post('board.focus', { projectId: focusedProject })
    } catch (error) {
      if (focusedWorkspace === id) focusedWorkspace = null
      orca.log(`workspace.list after a focus change: ${(error as Error).message}`)
    }
  })
}
