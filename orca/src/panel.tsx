import {
  Badge, Button, Callout, Collapsible, EmptyState, Grid, Heading, IconButton, Input, List, ListItem, Select, Stack,
  read, set
} from 'orca'
import { DetailView } from './detail-view'
import { JiraError, JiraFilterControls, MissingDocuments } from './jira-filter'
import { StatusSection } from './list-view'
import {
  ALL_PROJECTS, ALL_STATUSES, COLUMNS, DONE_DAYS, DORMANT_DAYS, byUrgency, isDormant, isKnownStatus,
  lastAction, matchesSearch, mock, jqlQuery, mineOnly, projectFilter, projectOptions, searchQuery, selectedKey, sprintOnly,
  statusFilter, statusLabel
} from './model'
import { issues, queryJira, trackerOf, unreadableProjects, type Issue } from './sample'

// Listed across all projects: a project filter must never hide that Claude is waiting somewhere.
function WaitingSection({ waiting }: { waiting: Issue[] }) {
  if (waiting.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={3}>Wartet auf dich <Badge tone="warning">{String(waiting.length)}</Badge></Heading>
      <List label="Wartet auf dich">
        {waiting.map(i => (
          <ListItem
            key={i.key}
            icon="bell"
            title={i.title}
            description={`Zum Agenten · ${i.project} · ${i.key}`}
            onPress={mock('Zum wartenden Agenten wechseln', i.key)}
          />
        ))}
      </List>
    </Stack>
  )
}

const resetFilters = () => {
  set(projectFilter, ALL_PROJECTS)
  set(statusFilter, ALL_STATUSES)
  set(searchQuery, '')
}

const open = (issue: Issue) => () => set(selectedKey, issue.key)

const foldedDescription = (issue: Issue, showProject: boolean, state: string) =>
  [showProject && issue.project, issue.key, state].filter(Boolean).join(' · ')

// Grouped by status; the status filter narrows it to one group, like the filters in Orca's task view.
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
      {COLUMNS.map(c => (
        <StatusSection
          key={c.status}
          label={c.label}
          showProject={showProject}
          issues={visible.filter(i => i.status === c.status).sort(byUrgency)}
        />
      ))}
    </Stack>
  )
}

export default function Panel() {
  const action = read(lastAction)
  const options = projectOptions(issues)
  const stored = read(projectFilter)
  // A remembered project whose documents are gone would otherwise empty the list without a reason.
  const project = options.some(o => o.value === stored) ? stored : ALL_PROJECTS
  const status = read(statusFilter)
  const query = read(searchQuery)
  const filtered = project !== ALL_PROJECTS
  const jira = queryJira({ sprint: read(sprintOnly), mine: read(mineOnly), jql: read(jqlQuery) })
  const jiraKeys = jira && 'keys' in jira ? jira.keys : null
  const byLocalFilters = issues.filter(i => (!filtered || i.project === project) && matchesSearch(i, query))
  const shown = jiraKeys ? byLocalFilters.filter(i => trackerOf(i) === 'jira' && jiraKeys.has(i.key)) : byLocalFilters
  const isActive = (i: Issue) => isKnownStatus(i.status) && !isDormant(i)
  const active = shown.filter(isActive)
  const matchesStatus = (i: Issue) => status === ALL_STATUSES || i.status === status
  const hiddenByJira = jiraKeys ? byLocalFilters.filter(i => matchesStatus(i) && trackerOf(i) !== 'jira').length : 0
  const withoutDocument = jiraKeys ? [...jiraKeys].filter(k => !issues.some(i => i.key === k)).length : 0
  const visible = active.filter(matchesStatus)
  const dormant = shown.filter(i => isKnownStatus(i.status) && isDormant(i) && matchesStatus(i)).sort(byUrgency)
  const unknown = status === ALL_STATUSES ? shown.filter(i => !isKnownStatus(i.status)) : []
  const count = (s: string) => active.filter(i => i.status === s).length
  const selected = issues.find(i => i.key === read(selectedKey))
  const notice = action && (
    <Callout tone="accent" icon="info" title={`Mock: würde jetzt ${action}`}>
      <IconButton icon="close" label="Hinweis schließen" variant="ghost" size="sm" onPress={() => set(lastAction, null)} />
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
        <Grid columns={2} gap="sm">
          <Select
            label="Projekt"
            labelHidden
            value={project}
            options={options}
            onChange={value => set(projectFilter, value)}
          />
          {/* A Select instead of tabs: five status tabs overflow the 220 to 320px sidebar. */}
          <Select
            label="Status"
            labelHidden
            value={status}
            options={[
              { value: ALL_STATUSES, label: 'Alle Status' },
              ...COLUMNS.map(c => ({ value: c.status, label: `${c.label} (${count(c.status)})` }))
            ]}
            onChange={value => set(statusFilter, value)}
          />
        </Grid>
        <Input
          label="Tickets durchsuchen"
          labelHidden
          type="search"
          placeholder="Titel, Schlüssel, Projekt"
          value={query}
          onChange={value => set(searchQuery, value)}
        />
      </Stack>
      <JiraFilterControls hidden={hiddenByJira} error={jira && 'error' in jira ? jira.error : undefined} />
      <JiraError result={jira} />

      {unreadableProjects.map(p => (
        <Callout key={p} tone="danger" icon="error" title={`${p} nicht lesbar, letzter Stand angezeigt`} />
      ))}

      {notice}

      <WaitingSection waiting={issues.filter(i => i.live === 'waiting').sort(byUrgency)} />

      <StatusList visible={visible} showProject={!filtered} />
      <MissingDocuments count={withoutDocument} />

      {unknown.length > 0 && (
        <Collapsible title={`Status prüfen (${unknown.length})`} description="Status, den das Board nicht kennt">
          <List label="Dokumente mit unbekanntem Status">
            {unknown.map(i => <ListItem key={i.key} icon="warning" title={i.title} description={foldedDescription(i, !filtered, `Status „${i.status}“`)} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}

      {dormant.length > 0 && (
        <Collapsible title={`Ruhend (${dormant.length})`} description={`Ohne Änderung seit ${DORMANT_DAYS} Tagen, erledigt seit ${DONE_DAYS} Tagen`}>
          <List label="Ruhende Dokumente">
            {dormant.map(i => <ListItem key={i.key} icon="pause" title={i.title} description={foldedDescription(i, !filtered, statusLabel(i.status))} onPress={open(i)} />)}
          </List>
        </Collapsible>
      )}
    </Stack>
  )
}
