import {
  Button, Callout, Collapsible, EmptyState, Grid, IconButton, Input, List, ListItem, Row, Select, Spinner,
  Stack, Text, plugin, read, set, type PanelContext
} from 'orca'
import type { Issue } from './board'
import { DetailView } from './detail-view'
import { BandSection } from './list-view'
import { CreateView } from './create-view'
import { trackerRows } from './tracker-view'
import {
  ALL_PROJECTS, ALL_STATUSES, COLUMNS, DORMANT_DAYS, actionError, bandOf, board, byUrgency, creating, filtersShown, isDormant, isKnownStatus,
  chooseProject, focusProject, followFocus, setFollowFocus, issueId, loadBoard, selectIssue, loadFocus, loadError, matchesSearch, nextExpanded, projectFilter, projectOptions, run, searchQuery, selectedKey, statusFilter,
  statusLabel
} from './model'

const RELOAD_DELAY_MS = 2000

// Agents change state in bursts, so reloads triggered by the worker are coalesced.
export function setup(ctx: PanelContext): void {
  let timer: ReturnType<typeof setTimeout> | null = null
  ctx.subscriptions.push(plugin.on('board.changed', () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; void loadBoard() }, RELOAD_DELAY_MS)
  }))
  ctx.subscriptions.push({ dispose: () => { if (timer) clearTimeout(timer) } })
  ctx.subscriptions.push(plugin.on('board.focus', ({ projectId }) => focusProject(projectId)))
  // A remembered project gets its tracker tickets too, unless the focus already asked for them.
  void loadBoard().then(loadFocus).then(() => chooseProject(read(projectFilter)))
}

// The one thing to do first, from any project: a project filter must never hide that Claude is
// waiting somewhere. Further waiting tickets stand under "Braucht dich".
function WaitingCallout({ issue }: { issue: Issue }) {
  return (
    <Callout tone="warning" icon="bell" title="Claude wartet auf deine Antwort">
      <Stack gap="sm">
        <Text size="sm">{[issue.key, issue.title, issue.project, !issue.workspaceId && 'Kein Orca-Workspace gefunden'].filter(Boolean).join(' · ')}</Text>
        <Row gap="sm" wrap>
          <Button
            size="sm"
            variant="solid"
            icon="next"
            disabled={!issue.workspaceId}
            onPress={issue.workspaceId ? run({ kind: 'jump-to-agent', workspaceId: issue.workspaceId }) : undefined}
          >Zum Agenten</Button>
          <Button size="sm" variant="ghost" onPress={() => selectIssue(issue)}>Details</Button>
        </Row>
      </Stack>
    </Callout>
  )
}

const resetFilters = () => {
  chooseProject(ALL_PROJECTS)
  set(statusFilter, ALL_STATUSES)
  set(searchQuery, '')
}

// A hidden filter would narrow the list without showing why, so hiding the row clears it.
const toggleFilters = () => {
  if (read(filtersShown)) {
    set(searchQuery, '')
    set(statusFilter, ALL_STATUSES)
  }
  set(filtersShown, !read(filtersShown))
}

const open = (issue: Issue) => () => selectIssue(issue)

const foldedDescription = (issue: Issue, showProject: boolean, state: string) =>
  [issue.key, state, showProject && issue.project].filter(Boolean).join(' · ')

// Sorted by the next step, not by status: what needs you, what runs, what has not started. The
// status stays in each row's text and in the status filter.
function Bands({ waiting, visible, showProject, tracker }: { waiting: Issue[]; visible: Issue[]; showProject: (issue: Issue) => boolean; tracker: ReturnType<typeof trackerRows> }) {
  const inBand = (band: string) => visible.filter(i => i.live !== 'waiting' && bandOf(i) === band).sort(byUrgency)
  const attention = [...waiting, ...inBand('attention')]
  const working = inBand('working')
  const next = inBand('next')
  if (attention.length + working.length + next.length + tracker.rows.length === 0 && !tracker.footer) {
    return (
      <EmptyState icon="search" title="Keine Tickets gefunden" description="Keine Tickets für die gewählten Filter">
        <Button size="sm" variant="outline" onPress={resetFilters}>Filter zurücksetzen</Button>
      </EmptyState>
    )
  }
  return (
    <Stack gap="md">
      <BandSection label="Braucht dich" tone="warning" issues={attention} showProject={showProject} />
      <BandSection label="In Arbeit" tone="neutral" issues={working} showProject={showProject} />
      <BandSection
        label="Als Nächstes"
        tone="neutral"
        hint="Noch ohne Worktree. Ein Klick führt zum Anlegen."
        issues={next}
        showProject={showProject}
        extra={tracker.rows}
        footer={tracker.footer}
        idleIcon="add"
        fold={{ expanded: read(nextExpanded), toggle: () => set(nextExpanded, !read(nextExpanded)) }}
      />
    </Stack>
  )
}

export default function Panel() {
  const data = read(board)
  const failure = read(loadError)
  const error = read(actionError)
  const stored = read(projectFilter)
  const status = read(statusFilter)
  const query = read(searchQuery)
  const selectedId = read(selectedKey)
  const follow = read(followFocus)
  const filtersOpen = read(filtersShown)

  if (!data) {
    return failure
      ? (
        <Callout tone="danger" icon="error" title={`Issues nicht geladen: ${failure}`}>
          <Button size="sm" onPress={loadBoard}>Erneut laden</Button>
        </Callout>
      )
      : <Spinner label="Issues werden geladen" />
  }

  const issues = data.issues
  if (issues.length === 0 && data.unreadable.length === 0) {
    return (
      <EmptyState icon="file-text" title="Noch keine Issue-Dokumente" description="In keinem Orca-Projekt gibt es .issues/. /i:new legt das erste an.">
        <Button size="sm" onPress={loadBoard}>Neu laden</Button>
      </EmptyState>
    )
  }
  const options = projectOptions(issues)
  // A remembered project whose documents are gone would otherwise empty the list without a reason.
  const project = options.some(o => o.value === stored) ? stored : ALL_PROJECTS
  const filtered = project !== ALL_PROJECTS
  const shown = issues.filter(i => (!filtered || i.projectId === project) && matchesSearch(i, query))
  const matchesStatus = (i: Issue) => status === ALL_STATUSES || i.status === status
  const active = shown.filter(i => isKnownStatus(i.status) && !isDormant(i))
  const visible = shown.filter(i => isKnownStatus(i.status) && matchesStatus(i))
  const folded = visible.filter(i => bandOf(i) === null).sort(byUrgency)
  // Waiting tickets of every project; the most urgent one stands on top, the others lead "Braucht dich".
  const [firstWaiting, ...waiting] = issues.filter(i => i.live === 'waiting').sort(byUrgency)
  const showProject = (i: Issue) => !filtered || i.projectId !== project
  const unknown = status === ALL_STATUSES ? shown.filter(i => !isKnownStatus(i.status)) : []
  const count = (s: string) => active.filter(i => i.status === s).length
  const selected = issues.find(i => issueId(i) === selectedId)
  // A failed reload keeps the old list, so it has to say that the list may be stale.
  const message = error ?? (failure && `Issues nicht neu geladen: ${failure}`)
  const notice = message && (
    <Callout tone="danger" icon="error" title={message}>
      <IconButton icon="close" label="Hinweis schließen" variant="ghost" size="sm" onPress={() => { set(actionError, null); set(loadError, null) }} />
    </Callout>
  )

  // The form and the details replace the list instead of opening beside it: the sidebar has no room for two panes.
  if (read(creating)) {
    return (
      <Stack gap="md">
        {notice}
        <CreateView />
      </Stack>
    )
  }
  if (selected) {
    return (
      <Stack gap="md">
        {notice}
        <DetailView issue={selected} />
      </Stack>
    )
  }

  return (
    <Stack gap="md">
      {/* A Stack, not a Toolbar: in a Toolbar arrow keys move between controls, which traps the cursor of the search field. */}
      <Stack gap="sm">
        {/* One row: the chosen project names the field, the rest are icon buttons whose labels say what a press does. */}
        <Row gap="xs" align="center">
          <Select
            label="Projekt"
            labelHidden
            value={project}
            options={options}
            onChange={chooseProject}
          />
          <IconButton
            icon="link"
            label={follow ? 'Projekt vom Workspace lösen' : 'Projekt dem Workspace folgen lassen'}
            variant={follow ? 'outline' : 'ghost'}
            tone={follow ? 'accent' : 'neutral'}
            onPress={() => void setFollowFocus(!follow)}
          />
          <IconButton
            icon="filter"
            label={filtersOpen ? 'Suche und Status ausblenden' : 'Suche und Status einblenden'}
            variant={filtersOpen ? 'outline' : 'ghost'}
            onPress={toggleFilters}
          />
          <IconButton icon="refresh" label="Issues neu laden" variant="ghost" onPress={loadBoard} />
        </Row>
        {filtersOpen && (
          <Grid columns={2} gap="sm">
            <Input
              label="Tickets durchsuchen"
              type="search"
              placeholder="Titel, Schlüssel, Projekt"
              value={query}
              onChange={value => set(searchQuery, value)}
            />
            {/* A Select instead of tabs: five status tabs overflow the 220 to 320px sidebar. */}
            <Select
              label="Status"
              value={status}
              options={[
                { value: ALL_STATUSES, label: 'Alle Status' },
                ...COLUMNS.map(c => ({ value: c.status, label: `${c.label} (${count(c.status)})` }))
              ]}
              onChange={value => set(statusFilter, value)}
            />
          </Grid>
        )}
      </Stack>
      {data.unreadable.map(p => (
        <Callout key={p} tone="danger" icon="error" title={`${p}: Issues nicht lesbar`} />
      ))}

      {notice}

      {firstWaiting && <WaitingCallout issue={firstWaiting} />}

      <Bands
        waiting={waiting}
        visible={visible}
        showProject={showProject}
        tracker={filtered && status === ALL_STATUSES ? trackerRows(project, issues, query) : { rows: [], footer: null }}
      />

      {unknown.length > 0 && (
        <Collapsible title={`Status prüfen (${unknown.length})`} description="Status, den das Board nicht kennt">
          <List label="Dokumente mit unbekanntem Status">
            {unknown.map(i => <ListItem key={issueId(i)} title={i.title} description={foldedDescription(i, !filtered, `Status „${i.status}“`)} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}

      {folded.length > 0 && (
        <Collapsible title={`Erledigt und ruhend (${folded.length})`} description={`Erledigt, oder ohne Änderung seit ${DORMANT_DAYS} Tagen`}>
          <List label="Erledigte und ruhende Dokumente">
            {folded.map(i => <ListItem key={issueId(i)} title={i.title} description={foldedDescription(i, !filtered, statusLabel(i.status))} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}
    </Stack>
  )
}
