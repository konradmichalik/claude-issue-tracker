import { assert, mount, test } from 'orca/testing'
import * as panel from './panel'
import { trackerOf, type Issue } from './sample'

const WAITING_TITLE = 'Formular-Validierung im Checkout'
const rows = (view: Awaited<ReturnType<typeof mount>>, label: string) => view.findAll({ type: 'ListItem', label })

test('renders without errors or warnings, with waiting section, unknown status and dormant tickets', async () => {
  const view = await mount(panel)
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [], 'Orca drops nothing it would warn about')
  assert.equal(view.find({ type: 'Collapsible', label: 'Jira-Filter' })?.props.description, undefined, 'no explanation line while no Jira filter is active')
  assert.equal(rows(view, WAITING_TITLE).length, 2, 'waiting ticket is listed on top and in its status group')
  assert.ok(view.find({ type: 'Collapsible', label: 'Status prüfen (1)' }), 'unknown status is listed separately')
  assert.ok(view.find({ type: 'Collapsible', label: 'Ruhend (4)' }), 'old tickets are folded away')
  await view.unmount()
})

test('the project filter narrows the list but the waiting section keeps all projects', async () => {
  const view = await mount(panel)
  await view.select({ type: 'Select', label: 'Projekt' }, 'kunde-website')
  assert.equal(rows(view, WAITING_TITLE).length, 1, 'only the waiting section still names it')
  assert.ok(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' }), 'ticket from the chosen project stays')
  await view.unmount()
})

test('the status filter shows only that status', async () => {
  const view = await mount(panel)
  await view.select({ type: 'Select', label: 'Status' }, 'in-review')
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'review ticket stays')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'ticket in progress is hidden')
  await view.unmount()
})

test('the search matches title, key and project', async () => {
  const view = await mount(panel)
  await view.type({ type: 'Input' }, 'gh-91')
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'found by key, ignoring case')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'other tickets are hidden')
  await view.type({ type: 'Input' }, 'kein Treffer', { replace: true })
  assert.ok(view.find({ type: 'EmptyState', label: 'Keine Tickets gefunden' }))
  await view.unmount()
})

test('a row spells out state and age first, then project, key and parent', async () => {
  const view = await mount(panel)
  const working = view.find({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.match(String(working?.props.description), /^arbeitet · gestern · typo3-ext-demo · GH-88/, 'state is text, not only an icon')
  const child = rows(view, WAITING_TITLE).at(-1)
  assert.match(String(child?.props.description), /Teil von DEMO-400/)
  assert.notEqual(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })?.props.icon, 'check', 'unread is not drawn as done')
  assert.ok(view.find({ type: 'ListItem', label: 'Sitemap ohne Archivseiten' })?.props.description?.toString().includes('Branch gemergt'))
  await view.unmount()
})

test('pressing a row opens its details and Back returns to the list', async () => {
  const view = await mount(panel)
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ type: 'Heading', text: 'PHP 8.4 Kompatibilität' }), 'title is the heading')
  assert.ok(view.find({ type: 'KeyValue' }), 'facts are listed')
  assert.equal(view.findAll({ type: 'Select' }).length, 0, 'the list filters are gone')
  await view.press({ type: 'Button', text: 'Zurück zur Liste' })
  assert.ok(view.find({ type: 'Select', label: 'Projekt' }), 'back in the list')
  await view.unmount()
})

test('details show requirements as text, sessions and tracker actions', async () => {
  const view = await mount(panel)
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  const requirements = view.find({ type: 'KeyValue', label: 'Anforderungen' })?.props.items as { label: string; value: string }[]
  assert.deepEqual(requirements?.[0], { label: 'erledigt', value: 'Rector-Regeln für PHP 8.4 ergänzen', tone: 'success' }, 'checkbox state is spelled out')
  assert.equal(requirements?.at(-1)?.label, 'offen')
  assert.ok(view.find({ text: /Rector meldet 12 Stellen/ }), 'latest finding')
  assert.ok(view.find({ text: /Bitte auch 8.3 weiter unterstützen/ }), 'latest tracker comment')
  await view.press({ type: 'ListItem', label: /^läuft/ })
  assert.ok(view.find({ type: 'Callout', label: 'Mock: würde jetzt Zum laufenden Agenten springen für GH-88' }))
  await view.press({ type: 'ListItem', label: /^\d{4}-/ })
  assert.ok(view.find({ type: 'Callout', label: /Session .* fortsetzen für GH-88/ }))
  await view.press({ type: 'Button', text: 'Im Browser öffnen' })
  assert.ok(view.find({ type: 'Callout', label: 'Mock: würde jetzt Ticket im Browser öffnen für GH-88' }))
  await view.unmount()
})

test('details of a ticket without tracker or sessions leave those parts out', async () => {
  const view = await mount(panel)
  await view.press({ type: 'ListItem', label: 'Cache-Schicht vereinfachen' })
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ type: 'Heading', text: 'Cache-Schicht vereinfachen' }), 'details are open')
  assert.ok(view.find({ type: 'Button', text: 'Dokument öffnen' }), 'document action is always there')
  assert.equal(view.findAll({ type: 'Button', text: 'Im Browser öffnen' }).length, 0)
  assert.equal(view.findAll({ type: 'Heading', text: 'Sessions' }).length, 0)
  await view.unmount()
})

test('a mock action names what the real panel would do', async () => {
  const view = await mount(panel)
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Workspace öffnen' })
  assert.ok(view.find({ type: 'Callout', label: 'Mock: würde jetzt Workspace öffnen für GH-88' }))
  await view.unmount()
})

test('the current sprint narrows to Jira tickets in the sprint and counts the ones without a document', async () => {
  const view = await mount(panel)
  await view.toggle({ type: 'Collapsible', label: /^Jira-Filter/ })
  await view.toggle({ type: 'Switch', label: 'Aktueller Sprint' })
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ type: 'Collapsible', label: 'Jira-Filter: Sprint' }), 'the folded title names the active filter')
  assert.ok(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' }), 'sprint ticket stays')
  assert.equal(rows(view, 'Cache-Schicht vereinfachen').length, 0, 'ticket without tracker is hidden')
  assert.equal(rows(view, 'README überarbeiten').length, 0, 'GitHub ticket is hidden')
  assert.equal(rows(view, 'Footer-Links korrigieren').length, 0, 'Jira ticket outside the sprint is hidden')
  assert.equal(view.find({ type: 'Collapsible', label: /^Jira-Filter/ })?.props.description, '4 Tickets außerhalb von Jira ausgeblendet', 'says what the filter hides, without a line of its own')
  assert.ok(view.find({ type: 'Callout', label: '3 Tickets im Filter ohne Dokument' }))
  await view.press({ type: 'Button', text: 'In Orca-Aufgaben öffnen' })
  assert.ok(view.find({ type: 'Callout', label: 'Mock: würde jetzt die Orca-Aufgaben mit diesem Filter öffnen' }))
  await view.unmount()
})

test('sprint and assignee filters combine', async () => {
  const view = await mount(panel)
  await view.toggle({ type: 'Collapsible', label: /^Jira-Filter/ })
  await view.toggle({ type: 'Switch', label: 'Aktueller Sprint' })
  await view.toggle({ type: 'Switch', label: 'Mir zugewiesen' })
  assert.ok(view.find({ type: 'Collapsible', label: 'Jira-Filter: Sprint, mir zugewiesen' }))
  assert.equal(rows(view, 'Cache-Tags für die News-Liste').length, 0, 'sprint ticket assigned to someone else is hidden')
  assert.ok(view.find({ type: 'ListItem', label: 'Sitemap ohne Archivseiten' }), 'my sprint ticket stays')
  assert.equal(view.find({ type: 'Callout', label: /ohne Dokument/ })?.props.title, '1 Ticket im Filter ohne Dokument')
  await view.unmount()
})

test('free JQL applies on Enter and a rejected query leaves the list unfiltered', async () => {
  const view = await mount(panel)
  await view.toggle({ type: 'Collapsible', label: /^Jira-Filter/ })
  await view.type({ type: 'Input', label: 'JQL' }, 'labels = frontend', { submit: true })
  assert.ok(view.find({ type: 'Collapsible', label: 'Jira-Filter: JQL „labels = frontend“' }), 'the active query stays visible when folded')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'filter applies')
  await view.type({ type: 'Input', label: 'JQL' }, 'summary ~ "offen', { replace: true, submit: true })
  assert.ok(view.find({ type: 'Callout', label: /^Jira lehnt die Abfrage ab/ }))
  assert.ok(view.find({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' }), 'list falls back to unfiltered')
  await view.unmount()
})

test('a finished agent is not shown as running in the details', async () => {
  const view = await mount(panel)
  await view.press({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })
  assert.equal(view.findAll({ type: 'ListItem', label: /^läuft/ }).length, 0, 'unread means the agent is done')
  assert.match(String(view.find({ type: 'ListItem', label: /^\d{4}-/ })?.props.description), /^Fortsetzen/, 'the row says what pressing does')
  await view.unmount()
})

test('Redmine keys are not taken for Jira keys', () => {
  const issue = (key: string) => ({ key }) as Issue
  assert.equal(trackerOf(issue('RM-12')), 'redmine')
  assert.equal(trackerOf(issue('GH-12')), 'github')
  assert.equal(trackerOf(issue('DEMO-12')), 'jira')
})

test('the status filter narrows the folded sections too and their rows open details', async () => {
  const view = await mount(panel)
  await view.select({ type: 'Select', label: 'Status' }, 'analysis')
  assert.ok(view.find({ type: 'Collapsible', label: 'Ruhend (1)' }), 'only the dormant analysis ticket')
  assert.equal(view.findAll({ type: 'Collapsible', label: /^Status prüfen/ }).length, 0, 'unknown status has no place under a chosen status')
  await view.toggle({ type: 'Collapsible', label: 'Ruhend (1)' })
  await view.press({ type: 'ListItem', label: 'CI auf neue Runner umstellen' })
  assert.ok(view.find({ type: 'Heading', text: 'CI auf neue Runner umstellen' }))
  await view.unmount()
})
