import { atom, host, plugin, set, type IconName, type Tone } from 'orca'
import type { Board, Issue, Live, Status } from './board'
import type { BoardAction } from './protocol'

export const DORMANT_DAYS = 14
export const DONE_DAYS = 7
export const ALL_PROJECTS = 'all'
export const ALL_STATUSES = 'all'
const DAY = 24 * 60 * 60 * 1000

// Icon and tone are cues; the status is always written out next to them. Accent renders as a solid
// pill and warning means "wartet auf dich", so the open columns stay neutral.
export const COLUMNS: { status: Status; label: string; icon: IconName; tone: Tone }[] = [
  { status: 'analysis', label: 'Analyse', icon: 'lightbulb', tone: 'neutral' },
  { status: 'in-progress', label: 'In Arbeit', icon: 'hammer', tone: 'neutral' },
  { status: 'in-review', label: 'Im Review', icon: 'flag', tone: 'neutral' },
  { status: 'done', label: 'Erledigt', icon: 'check', tone: 'success' }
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
export const projectFilter = atom('projectFilter', ALL_PROJECTS)
export const statusFilter = atom('statusFilter', ALL_STATUSES)
export const searchQuery = atom('')
export const selectedKey = atom<string | null>(null)

// Keys repeat across projects (the same Jira ticket in two repos), so the project is part of the id.
export const issueId = (issue: Issue) => `${issue.projectId}/${issue.key}`

// The filter follows the focused workspace; a project without documents falls back to all in the panel.
export const focusProject = (projectId: string | null) => set(projectFilter, projectId ?? ALL_PROJECTS)

export async function loadFocus(): Promise<void> {
  try {
    const { projectId } = await plugin.request('board.focused')
    if (projectId) focusProject(projectId)
  } catch {
    // A failed request (the worker restarting) leaves the filter where it was.
  }
}

export async function loadBoard(): Promise<void> {
  try {
    set(board, await plugin.request('board.load'))
    set(loadError, null)
  } catch (error) {
    set(loadError, (error as Error).message)
  }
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

// A local document has no ticket: /i:report cannot post for it, so the list says so.
export const isLocal = (issue: Issue) => issue.tracker === 'none'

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
