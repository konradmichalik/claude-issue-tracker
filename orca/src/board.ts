// Joins the rows `bin/i list --json` prints per project with Orca's workspaces. Pure, so it is
// tested without a host; src/worker.ts gathers the inputs.
export type Status = 'analysis' | 'in-progress' | 'in-review' | 'done'
export type Live = 'waiting' | 'working' | 'unread'

/** One row of `bin/i list --json`, see lib/listing.js. */
export interface Row {
  file: string
  key: string
  title: string
  status: string
  tracker: string
  url: string | null
  branch: string | null
  updated: string
  progress: { checked: number; total: number }
  requirements: { text: string; checked: boolean }[]
  nextStep: string | null
  finding: string | null
  sessions: { date: string; id: string; branch: string }[]
  trackerStatus: string | null
  parent: string | null
  comment: { date: string; text: string } | null
  merged: boolean
}

export interface Project { id: string; name: string; path: string }

export interface Workspace {
  id: string
  projectId?: string | null
  path: string
  branch: string | null
  status?: { state: 'working' | 'permission' | 'done' | 'active' | 'inactive'; unread: boolean }
}

export type ProjectResult = { project: Project; rows: Row[]; dir: string } | { project: Project; error: string }

export interface Session {
  date: string
  id: string
  branch: string
  workspaceId: string | null
  /** Set when a session with a branch workspace has no single transcript in any workspace folder of its project. */
  lost?: true
}

export interface Issue extends Omit<Row, 'file' | 'sessions'> {
  project: string
  projectId: string
  /** By the branch it ran on here; the worker then moves each session to the workspace whose transcript folder holds it. */
  sessions: Session[]
  live?: Live
  /** Where "open workspace", "jump to agent" and "resume" act: the branch's workspace, else the main checkout. */
  workspaceId: string | null
  /** The branch is checked out in a workspace of its own; false when workspaceId is only the main checkout. */
  hasWorktree: boolean
  /** `.issues/` lives in the main checkout, so the document opens there. */
  documentWorkspaceId: string | null
  /** Relative to the main checkout: `editor.open` refuses absolute paths. */
  documentPath: string | null
}

export interface Board { issues: Issue[]; unreadable: string[] }

function liveOf(status: Workspace['status']): Live | undefined {
  if (!status) return undefined
  if (status.state === 'permission') return 'waiting'
  if (status.state === 'working') return 'working'
  return status.unread ? 'unread' : undefined
}

export function buildBoard(results: ProjectResult[], workspaces: Workspace[]): Board {
  const issues: Issue[] = []
  const unreadable: string[] = []
  for (const result of results) {
    if ('error' in result) { unreadable.push(result.project.name); continue }
    const own = workspaces.filter(w => w.projectId === result.project.id)
    const main = own.find(w => w.path === result.project.path) ?? null
    // Only an exact, unambiguous branch match: a wrong badge is worse than none.
    const onBranch = (branch: string | null) => {
      const matches = branch ? own.filter(w => w.branch === branch) : []
      return matches.length === 1 ? matches[0] : null
    }
    for (const { file, sessions, ...row } of result.rows) {
      const match = onBranch(row.branch)
      // Orca refuses a worker answer with an undefined field, so `live` is omitted rather than undefined.
      const live = match ? liveOf(match.status) : undefined
      issues.push({
        ...row,
        project: result.project.name,
        projectId: result.project.id,
        ...(live ? { live } : {}),
        sessions: sessions.map(s => ({ ...s, workspaceId: onBranch(s.branch)?.id ?? null })),
        workspaceId: (match ?? main)?.id ?? null,
        hasWorktree: !!match,
        documentWorkspaceId: main?.id ?? null,
        documentPath: main && result.dir.startsWith(`${main.path}/`) ? `${result.dir.slice(main.path.length + 1)}/${file}` : null
      })
    }
  }
  return { issues, unreadable }
}
