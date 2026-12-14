import { Callout, IconButton, ListItem, Row, Skeleton, Text, read, type OrcaElement } from 'orca'
import type { Issue } from './board'
import { loadTracker, openCreate, tracker } from './model'

// Open tickets of the chosen project that have no document yet, as rows of "Als Nächstes": a press
// opens the form for a new worktree, whose agent then writes the document with /i:new.
export function trackerRows(projectId: string, issues: Issue[], query: string): { rows: OrcaElement[]; footer: OrcaElement | null } {
  const state = read(tracker)
  if (!state || state.projectId !== projectId) return { rows: [], footer: null }
  const reload = <IconButton icon="refresh" label="Tracker-Tickets neu laden" variant="ghost" size="sm" disabled={state.loading} onPress={() => loadTracker(projectId)} />

  if (state.error) {
    return { rows: [], footer: <Callout tone="danger" icon="error" title={`Tracker nicht abgefragt: ${state.error}`}>{reload}</Callout> }
  }
  if (!state.answer) {
    return { rows: [], footer: <Skeleton shape="text" lines={2} label="Tracker-Tickets werden geladen" /> }
  }

  const { tickets, failed, truncated } = state.answer
  // GitHub keys carry no repository: a document about another repo's #12 is not this repo's GH-12.
  const own = issues.filter(i => i.projectId === projectId)
  const known = (key: string, url: string | null) => own.some(i => i.key === key && (!i.url || !url || i.url === url))
  const needle = query.trim().toLowerCase()
  const open = tickets.filter(t => !known(t.key, t.url) && (!needle || `${t.title} ${t.key}`.toLowerCase().includes(needle)))
  const note = state.loading ? 'Tracker wird aktualisiert' : truncated ? 'Nicht alle Tracker-Tickets geladen' : `Im Tracker: ${open.length} offen ohne Dokument`
  const rows = open.map(t => (
    <ListItem
      key={`tracker-${t.key}`}
      icon="add"
      title={t.title}
      description={`${t.key} · ${t.status} · Im Tracker, ohne Dokument`}
      onPress={() => openCreate({ projectId, key: t.key, title: t.title, context: `Im Tracker: ${t.status}`, hasDocument: false, second: false })}
    />
  ))
  // Shown also without tickets: it holds the only way to ask the tracker again.
  const footer = (
    <Row gap="xs" align="center">
      <Text size="xs" muted>{[note, failed.length > 0 && `Nicht abgefragt: ${failed.join(', ')}`].filter(Boolean).join(' · ')}</Text>
      {reload}
    </Row>
  )
  return { rows, footer }
}
