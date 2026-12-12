import {
  Badge, Button, Callout, Collapsible, EmptyState, Grid, Heading, IconButton, Input, List, ListItem, Row, Select, Spinner,
  Stack, plugin, read, set, type PanelContext
} from 'orca'
import type { Issue } from './board'
import { DetailView } from './detail-view'
import { StatusSection } from './list-view'
import { TrackerSection } from './tracker-view'
import {
  ALL_PROJECTS, ALL_STATUSES, COLUMNS, DONE_DAYS, LIVE, DORMANT_DAYS, actionError, board, byUrgency, filtersShown, isDormant, isKnownStatus,
  chooseProject, focusProject, followFocus, setFollowFocus, issueId, loadBoard, selectIssue, loadFocus, loadError, matchesSearch, projectFilter, projectOptions, run, searchQuery, selectedKey, statusFilter,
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

// Listed across all projects: a project filter must never hide that Claude is waiting somewhere.
function WaitingSection({ waiting }: { waiting: Issue[] }) {
  if (waiting.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={2}>Wartet auf dich <Badge tone="warning">{String(waiting.length)}</Badge></Heading>
      <List label="Wartet auf dich">
        {waiting.map(i => (
          <ListItem
            key={issueId(i)}
            icon={LIVE.waiting.icon}
            title={i.title}
            description={`${i.workspaceId ? 'Zum Agenten' : 'Kein Orca-Workspace gefunden'} · ${i.key} · ${i.project}`}
            disabled={!i.workspaceId}
            onPress={i.workspaceId ? run({ kind: 'jump-to-agent', workspaceId: i.workspaceId }) : undefined}
          />
        ))}
      </List>
    </Stack>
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

// A waiting issue stays in its group too: its row on top only jumps to the agent, this one opens the details.
const agentActive = (i: Issue) => i.live === 'working' || i.live === 'unread'

// Grouped by status; the status filter narrows it to one group, like the filters in Orca's task view.
// Issues an agent is on stand above in their own section, so the eye finds them without reading.
function StatusList({ visible, showProject }: { visible: Issue[]; showProject: boolean }) {
  if (visible.length === 0) {
    return (
      <EmptyState icon="search" title="Keine Tickets gefunden" description="Keine Tickets für die gewählten Filter">
        <Button size="sm" variant="outline" onPress={resetFilters}>Filter zurücksetzen</Button>
      </EmptyState>
    )
  }
  return (
    <Stack gap="md">
      <StatusSection
        column={{ label: 'Agent aktiv', tone: 'accent' }}
        showProject={showProject}
        issues={visible.filter(agentActive).sort(byUrgency)}
      />
      {COLUMNS.map(c => (
        <StatusSection
          key={c.status}
          column={c}
          showProject={showProject}
          issues={visible.filter(i => i.status === c.status && !agentActive(i)).sort(byUrgency)}
        />
      ))}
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
  const visible = active.filter(matchesStatus)
  const dormant = shown.filter(i => isKnownStatus(i.status) && isDormant(i) && matchesStatus(i)).sort(byUrgency)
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

  // Details replace the list instead of opening beside it: the sidebar has no room for two panes.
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

      <WaitingSection waiting={issues.filter(i => i.live === 'waiting').sort(byUrgency)} />

      <StatusList visible={visible} showProject={!filtered} />

      {filtered && status === ALL_STATUSES && <TrackerSection projectId={project} issues={issues} query={query} />}

      {unknown.length > 0 && (
        <Collapsible title={`Status prüfen (${unknown.length})`} description="Status, den das Board nicht kennt">
          <List label="Dokumente mit unbekanntem Status">
            {unknown.map(i => <ListItem key={issueId(i)} title={i.title} description={foldedDescription(i, !filtered, `Status „${i.status}“`)} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}

      {dormant.length > 0 && (
        <Collapsible title={`Ruhend (${dormant.length})`} description={`Ohne Änderung seit ${DORMANT_DAYS} Tagen, erledigt seit ${DONE_DAYS} Tagen`}>
          <List label="Ruhende Dokumente">
            {dormant.map(i => <ListItem key={issueId(i)} title={i.title} description={foldedDescription(i, !filtered, statusLabel(i.status))} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}
    </Stack>
  )
}
