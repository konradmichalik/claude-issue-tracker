// The plugin's worker: reads every local Orca project's `.issues/` through `bin/i list --json` and
// joins the rows with the workspaces' agent state. It never writes a document or calls a tracker.
import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { OrcaWorkerApi } from 'orca/worker'
import { buildBoard, type Project, type ProjectResult, type Row, type Workspace } from './board'
import type { BoardAction } from './protocol'

const TIMEOUT_MS = 5000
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
function listProject(bin: string, project: Project): Promise<ProjectResult> {
  return new Promise(resolve => {
    execFile(
      process.execPath,
      [bin, 'list', '--json'],
      { cwd: project.path, timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
      (error, stdout) => {
        if (error) return resolve({ project, error: error.message })
        try {
          const out = JSON.parse(stdout) as { dir: string; issues: Row[] }
          resolve({ project, rows: out.issues, dir: out.dir })
        } catch {
          resolve({ project, error: 'bin/i lieferte kein JSON, die installierte Version kennt list --json vermutlich noch nicht' })
        }
      }
    )
  })
}

async function inBatches<T, R>(items: T[], size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += size) results.push(...await Promise.all(items.slice(i, i + size).map(run)))
  return results
}

async function loadBoard(orca: OrcaWorkerApi) {
  const bin = findBin()
  const { projects } = await orca.host.call('project.list', {})
  const local = projects.filter(p => p.hostId === 'local' && p.kind === 'git' && !p.hidden && existsSync(join(p.path, '.issues')))
  const results = bin
    ? await inBatches(local, PARALLEL, p => listProject(bin, { id: p.id, name: p.name, path: p.path }))
    : local.map(p => ({ project: { id: p.id, name: p.name, path: p.path }, error: 'bin/i nicht gefunden' }))
  const { workspaces } = await orca.host.call('workspace.list', { includeStatus: true })
  return buildBoard(results, workspaces as Workspace[])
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

async function act(orca: OrcaWorkerApi, action: BoardAction) {
  switch (action.kind) {
    case 'open-workspace': return orca.host.call('workspace.open', { workspaceId: action.workspaceId })
    case 'open-document': return orca.host.call('editor.open', { workspaceId: action.workspaceId, path: action.path })
    case 'jump-to-agent': return jumpToAgent(orca, action.workspaceId)
    case 'resume-session': return resume(orca, action.workspaceId, action.sessionId)
  }
}

export default function activate(orca: OrcaWorkerApi): void {
  orca.panels.handle('board.load', () => loadBoard(orca))
  orca.panels.handle('board.act', async action => {
    try {
      await act(orca, action)
      return { ok: true }
    } catch (error) {
      orca.log(`board.act ${action.kind}: ${(error as Error).message}`)
      return { ok: false, message: (error as Error).message }
    }
  })
  orca.events.on('agent.status.changed', () => orca.panels.post('board.changed', {}))
}
