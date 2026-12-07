import { Callout, Collapsible, IconButton, List, ListItem, Skeleton, Stack, Text, read } from 'orca'
import type { Issue } from './board'
import { loadTracker, run, tracker } from './model'

// Tickets of the chosen project that have no document yet. A press only opens the project's
// workspace: starting work on a ticket stays /i:new's job.
export function TrackerSection({ projectId, issues, query }: { projectId: string; issues: Issue[]; query: string }) {
  const state = read(tracker)
  if (!state || state.projectId !== projectId) return null
  const reload = <IconButton icon="refresh" label="Tracker-Tickets neu laden" variant="ghost" size="sm" disabled={state.loading} onPress={() => loadTracker(projectId)} />

  if (state.error) {
    return (
      <Callout tone="danger" icon="error" title={`Tracker nicht abgefragt: ${state.error}`}>
        {reload}
      </Callout>
    )
  }
  if (!state.answer) {
    return (
      <Collapsible title="Im Tracker offen" description="wird geladen">
        <Skeleton shape="text" lines={3} label="Tracker-Tickets werden geladen" />
      </Collapsible>
    )
  }

  const { tickets, failed, truncated, workspaceId } = state.answer
  // GitHub keys carry no repository: a document about another repo's #12 is not this repo's GH-12.
  const own = issues.filter(i => i.projectId === projectId)
  const known = (key: string, url: string | null) => own.some(i => i.key === key && (!i.url || !url || i.url === url))
  const needle = query.trim().toLowerCase()
  const open = tickets.filter(t => !known(t.key, t.url) && (!needle || `${t.title} ${t.key}`.toLowerCase().includes(needle)))
  const description = state.loading ? 'wird aktualisiert' : truncated ? 'Nicht alle Tickets geladen' : 'Ohne lokales Dokument'
  const action = workspaceId ? 'Workspace öffnen' : 'Kein Orca-Workspace für das Projekt'

  // Shown also when empty: it holds the only way to ask the tracker again.
  return (
    <Collapsible title={`Im Tracker offen (${open.length})`} description={description}>
      <Stack gap="xs">
        {reload}
        {failed.length > 0 && <Text size="xs">{`Nicht abgefragt: ${failed.join(', ')}`}</Text>}
        {open.length > 0 && (
          <List label="Im Tracker offen">
            {open.map(t => (
              <ListItem
                key={t.key}
                icon="folder"
                title={t.title}
                description={`${t.status} · ${t.key} · ${action}`}
                disabled={!workspaceId}
                onPress={workspaceId ? run({ kind: 'open-workspace', workspaceId }) : undefined}
              />
            ))}
          </List>
        )}
      </Stack>
    </Collapsible>
  )
}
