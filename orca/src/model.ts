import { atom, host, plugin, read, set, type Tone } from 'orca'
import type { Board, Issue, Live, Session, Status } from './board'
import type { BoardAction, SessionAgent, TrackerAnswer } from './protocol'

export const DORMANT_DAYS = 14
export const DONE_DAYS = 7
export const ALL_PROJECTS = 'all'
export const ALL_STATUSES = 'all'
const DAY = 24 * 60 * 60 * 1000

// Tone is a cue next to the written status. Accent renders as a solid pill and warning means
// "wartet auf dich", so the open columns stay neutral.
export const COLUMNS: { status: Status; label: string; tone: Tone }[] = [
  { status: 'analysis', label: 'Analyse', tone: 'neutral' },
  { status: 'in-progress', label: 'In Arbeit', tone: 'neutral' },
  { status: 'in-review', label: 'Im Review', tone: 'neutral' },
  { status: 'done', label: 'Erledigt', tone: 'success' }
]

// One signal per ticket, and only for the agent's live state, the way Orca's own workspace cards show it.
export const LIVE: Record<Live, { text: string; tone: 'warning' | 'accent' | 'success'; icon: 'bell' | 'agent' | 'info'; rank: number }> = {
  waiting: { text: 'wartet auf dich', tone: 'warning', icon: 'bell', rank: 0 },
  working: { text: 'arbeitet', tone: 'accent', icon: 'agent', rank: 1 },
  unread: { text: 'Antwort ungelesen', tone: 'success', icon: 'info', rank: 2 }
}

export const board = atom<Board | null>(null)
export const loadError = atom<string | null>(null)
export const actionError = atom<string | null>(null)
export const projectFilter = atom('projectFilter', ALL_PROJECTS, { persist: 'plugin' })
export const statusFilter = atom('statusFilter', ALL_STATUSES)
export const followFocus = atom('followFocus', true, { persist: 'plugin' })
export const searchQuery = atom('')
/** Whether the second filter row (search and status) is shown. */
export const filtersShown = atom(false)
export const nextExpanded = atom(false)
export const BAND_PREVIEW = 5
export const selectedKey = atom<string | null>(null)
/** The open tracker tickets of one project, asked for only when that project is chosen. */
export const tracker = atom<{ projectId: string; answer: TrackerAnswer | null; error: string | null; loading: boolean } | null>(null)
/** The ticket the "Neuer Worktree" form is open for. */
export interface CreateTarget { projectId: string; key: string; title: string; context: string; hasDocument: boolean; second: boolean }
export const creating = atom<CreateTarget | null>(null)
export const createName = atom('')
export const createAgent = atom(true)
export const createSetup = atom(true)
export const createPending = atom(false)
/** null until the open issue's agents have answered. */
export const sessionAgents = atom<SessionAgent[] | null>(null)

// Keys repeat across projects (the same Jira ticket in two repos), so the project is part of the id.
export const issueId = (issue: Issue) => `${issue.projectId}/${issue.key}`

// A project already asked is not asked again (another worktree of it took the focus), and one the
// panel does not show, having no documents, is not asked at all.
export function chooseProject(projectId: string): void {
  set(projectFilter, projectId)
  if (read(tracker)?.projectId === projectId) return
  if (read(board)?.issues.some(i => i.projectId === projectId)) void loadTracker(projectId)
  else { trackerRequest++; set(tracker, null) }
}

// The filter follows the focused workspace unless switched off; a project without documents falls back to all in the panel.
export function focusProject(projectId: string | null): void {
  if (read(followFocus)) chooseProject(projectId ?? ALL_PROJECTS)
}

// Switched on again, the filter catches up with the workspace focused meanwhile, which may have no project.
export async function setFollowFocus(on: boolean): Promise<void> {
  set(followFocus, on)
  if (!on) return
  try {
    focusProject((await plugin.request('board.focused')).projectId)
  } catch {
    // A failed request (the worker restarting) leaves the filter where it was.
  }
}

let trackerRequest = 0
// Orca's limit for a worker answer; the worker stops bin/i query a little earlier.
const TRACKER_TIMEOUT_MS = 120000

// Asked once per chosen project, not on every board reload: each tracker project is a network call.
// Only the latest request may answer, so a slow one never replaces a newer reload or project. A
// reload keeps what is shown, so the reload button and its focus stay in place.
export async function loadTracker(projectId: string): Promise<void> {
  const request = ++trackerRequest
  const before = read(tracker)
  set(tracker, before?.projectId === projectId ? { ...before, loading: true } : { projectId, answer: null, error: null, loading: true })
  try {
    const answer = await plugin.request('board.tracker', { projectId }, { timeoutMs: TRACKER_TIMEOUT_MS })
    if (request === trackerRequest) set(tracker, { projectId, answer, error: null, loading: false })
  } catch (error) {
    if (request === trackerRequest) set(tracker, { projectId, answer: null, error: (error as Error).message, loading: false })
  }
}

export async function loadFocus(): Promise<void> {
  try {
    const { projectId } = await plugin.request('board.focused')
    if (projectId) focusProject(projectId)
  } catch {
    // A failed request (the worker restarting) leaves the filter where it was.
  }
}

// Asked only for the open issue: one agents.list per workspace its sessions resume in, plus the
// issue's own, where an agent without a session id may run the newest session. A late answer
// for an issue no longer open is dropped. A failed reload keeps the last known state; a failed first
// request shows the sessions as not open, and resuming a running one only focuses its terminal.
export async function loadSessions(issue: Issue): Promise<void> {
  const id = issueId(issue)
  const workspaceIds = [...new Set([...issue.sessions.map(s => s.workspaceId), issue.workspaceId].filter((ws): ws is string => !!ws))]
  let agents: SessionAgent[] = []
  try {
    if (workspaceIds.length) agents = (await plugin.request('board.sessions', { workspaceIds })).agents
  } catch {
    if (read(sessionAgents) !== null) return
  }
  if (read(selectedKey) === id) set(sessionAgents, agents)
}

export function selectIssue(issue: Issue): void {
  set(sessionAgents, null)
  set(selectedKey, issueId(issue))
  void loadSessions(issue)
}

export async function loadBoard(): Promise<void> {
  try {
    const loaded = await plugin.request('board.load')
    set(board, loaded)
    set(loadError, null)
    const selected = loaded.issues.find(i => issueId(i) === read(selectedKey))
    if (selected) await loadSessions(selected)
  } catch (error) {
    set(loadError, (error as Error).message)
  }
}

export type SessionState = 'working' | 'waiting' | 'done' | 'closed'

// Older documents keep only the first 8 characters of a session id, so a prefix counts as a match.
export function sessionState(session: Session, agents: SessionAgent[]): { state: SessionState; terminalId: string | null } {
  const agent = agents.find(a => a.workspaceId === session.workspaceId && a.sessionId &&
    (a.sessionId === session.id || (session.id.length >= 8 && a.sessionId.startsWith(session.id))))
  if (!agent) return { state: 'closed', terminalId: null }
  const state = agent.state === 'blocked' || agent.state === 'waiting' ? 'waiting' : agent.state
  return { state, terminalId: agent.terminalId }
}

export const run = (action: BoardAction) => async () => {
  try {
    const result = await plugin.request('board.act', action)
    set(actionError, result.ok ? null : result.message || 'Aktion fehlgeschlagen')
  } catch (error) {
    set(actionError, (error as Error).message)
  }
}

// Only web addresses: the URL comes from the document, and a file or app link would launch locally.
export const isWebUrl = (url: string | null): url is string => !!url && /^https?:\/\//i.test(url)

export const openUrl = (url: string) => async () => {
  try {
    const result = await host.call('shell.openExternal', { url })
    set(actionError, result.opened ? null : 'Link nicht geöffnet')
  } catch (error) {
    set(actionError, (error as Error).message)
  }
}

const TRACKERS: Record<string, string> = { jira: 'Jira', github: 'GitHub', redmine: 'Redmine', none: 'keiner, nur lokal' }

export const trackerLabel = (tracker: string) => TRACKERS[tracker] ?? tracker

export const isKnownStatus = (status: string) => COLUMNS.some(c => c.status === status)

export const statusLabel = (status: string) => COLUMNS.find(c => c.status === status)?.label ?? status

// `updated` is a local calendar date. Both sides are taken as UTC midnight, so the difference is a
// whole number of calendar days, also in the hours after local midnight.
function ageInDays(date: string): number {
  const now = new Date()
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.max(0, Math.round((today - Date.parse(date)) / DAY))
}

export function ageText(date: string): string {
  const days = ageInDays(date)
  if (days === 0) return 'heute'
  if (days === 1) return 'gestern'
  return `vor ${days} Tagen`
}

export function isDormant(issue: Issue): boolean {
  if (issue.live) return false
  return ageInDays(issue.updated) >= (issue.status === 'done' ? DONE_DAYS : DORMANT_DAYS)
}

export type Band = 'attention' | 'working' | 'next'

// The band says what to do next: answer, carry on, or start. A done or dormant issue has none,
// unless its agent still works, waits or has news.
export function bandOf(issue: Issue): Band | null {
  if (issue.live === 'waiting' || issue.live === 'unread') return 'attention'
  if (issue.live === 'working') return 'working'
  if (issue.status === 'done' || isDormant(issue)) return null
  return issue.hasWorktree ? 'working' : 'next'
}

const rank = (issue: Issue) => (issue.live ? LIVE[issue.live].rank : 3)

export const byUrgency = (a: Issue, b: Issue) => rank(a) - rank(b) || b.updated.localeCompare(a.updated)

// "3 von 5" rather than "3/5", which a screen reader may read as a date.
export const progressText = (progress?: { checked: number; total: number }) =>
  progress && progress.total > 0 ? `${progress.checked} von ${progress.total}` : null

export function matchesSearch(issue: Issue, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return needle === '' || [issue.title, issue.key, issue.project].some(field => field.toLowerCase().includes(needle))
}

export function projectOptions(list: Issue[]) {
  const counts = new Map<string, number>()
  const names = new Map<string, string>()
  for (const i of list) {
    counts.set(i.projectId, (counts.get(i.projectId) || 0) + 1)
    names.set(i.projectId, i.project)
  }
  return [
    { value: ALL_PROJECTS, label: 'Alle Projekte' },
    ...[...counts.keys()]
      .sort((a, b) => (names.get(a) ?? '').localeCompare(names.get(b) ?? ''))
      .map(id => ({ value: id, label: `${names.get(id)} (${counts.get(id)})` }))
  ]
}

const UMLAUTS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }

// The key first, as branches in these projects start, then the title as a slug. A second worktree
// for the same ticket gets its own name, since a branch exists only once.
export function worktreeName(key: string, title: string, second: boolean): string {
  const slug = title.toLowerCase().replace(/[äöüß]/g, c => UMLAUTS[c]).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  const base = [key, slug].filter(Boolean).join('-').slice(0, 60).replace(/-+$/, '')
  return second ? `${base}-2` : base
}

export function openCreate(target: CreateTarget): void {
  set(createName, worktreeName(target.key, target.title, target.second))
  set(createAgent, true)
  set(createSetup, true)
  set(actionError, null)
  set(creating, target)
}

export const cancelCreate = () => set(creating, null)

// Created, the form closes onto the list: the worker's workspace.created event reloads the board,
// which then lists the ticket under "In Arbeit". A failure keeps the form with what was typed.
export async function createWorktree(): Promise<void> {
  const target = read(creating)
  if (!target || read(createPending)) return
  set(createPending, true)
  try {
    const result = await plugin.request('board.act', {
      kind: 'create-workspace',
      projectId: target.projectId,
      key: target.key,
      name: read(createName),
      startAgent: read(createAgent),
      runSetup: read(createSetup),
      hasDocument: target.hasDocument
    })
    if (result.ok) {
      set(creating, null)
      set(selectedKey, null)
      set(actionError, null)
    } else {
      set(actionError, result.message || 'Worktree nicht angelegt')
    }
  } catch (error) {
    set(actionError, (error as Error).message)
  } finally {
    set(createPending, false)
  }
}
