import { atom, set } from 'orca'
import type { Issue, Live, Status } from './sample'

export const DORMANT_DAYS = 14
export const DONE_DAYS = 7
export const ALL_PROJECTS = 'all'
export const ALL_STATUSES = 'all'
const DAY = 24 * 60 * 60 * 1000

export const COLUMNS: { status: Status; label: string }[] = [
  { status: 'analysis', label: 'Analyse' },
  { status: 'in-progress', label: 'In Arbeit' },
  { status: 'in-review', label: 'Im Review' },
  { status: 'done', label: 'Erledigt' }
]

// One signal per ticket, and only for the agent's live state, the way Orca's own workspace cards show it.
export const LIVE: Record<Live, { text: string; tone: 'warning' | 'accent' | 'success'; icon: 'bell' | 'agent' | 'info'; rank: number }> = {
  waiting: { text: 'wartet auf dich', tone: 'warning', icon: 'bell', rank: 0 },
  working: { text: 'arbeitet', tone: 'accent', icon: 'agent', rank: 1 },
  unread: { text: 'Antwort ungelesen', tone: 'success', icon: 'info', rank: 2 }
}

export const lastAction = atom<string | null>(null)
export const projectFilter = atom('projectFilter', ALL_PROJECTS)
export const statusFilter = atom('statusFilter', ALL_STATUSES)
export const searchQuery = atom('')
export const selectedKey = atom<string | null>(null)
export const sprintOnly = atom('sprintOnly', false)
export const mineOnly = atom('mineOnly', false)
export const jqlQuery = atom('jqlQuery', '')

export const mock = (what: string, key: string) => () => set(lastAction, `${what} für ${key}`)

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
  for (const i of list) counts.set(i.project, (counts.get(i.project) || 0) + 1)
  return [
    { value: ALL_PROJECTS, label: 'Alle Projekte' },
    ...[...counts.keys()].sort().map(p => ({ value: p, label: `${p} (${counts.get(p)})` }))
  ]
}
