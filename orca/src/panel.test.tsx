import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { BoardAction } from './protocol'
import { sampleBoard } from './sample'

// The panel against a stand-in worker that answers with the sample board and records each action.
async function mountBoard(answer: { ok: boolean; message?: string } = { ok: true }) {
  const acts: BoardAction[] = []
  const host = mockHost({
    requests: {
      'board.load': sampleBoard,
      'board.act': (action: BoardAction) => { acts.push(action); return answer }
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  return { view, acts, host }
}

const WAITING_TITLE = 'Formular-Validierung im Checkout'
const rows = (view: Awaited<ReturnType<typeof mount>>, label: string) => view.findAll({ type: 'ListItem', label })

test('renders without errors or warnings, with waiting section, unknown status and dormant tickets', async () => {
  const { view } = await mountBoard()
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [], 'Orca drops nothing it would warn about')
  assert.equal(rows(view, WAITING_TITLE).length, 2, 'waiting ticket is listed on top and in its status group')
  assert.ok(view.find({ type: 'Collapsible', label: 'Status prüfen (1)' }), 'unknown status is listed separately')
  assert.ok(view.find({ type: 'Collapsible', label: 'Ruhend (4)' }), 'old tickets are folded away')
  await view.unmount()
})

test('the project filter narrows the list but the waiting section keeps all projects', async () => {
  const { view } = await mountBoard()
  await view.select({ type: 'Select', label: 'Projekt' }, 'kunde-website')
  assert.equal(rows(view, WAITING_TITLE).length, 1, 'only the waiting section still names it')
  assert.ok(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' }), 'ticket from the chosen project stays')
  await view.unmount()
})

test('the status filter shows only that status', async () => {
  const { view } = await mountBoard()
  await view.select({ type: 'Select', label: 'Status' }, 'in-review')
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'review ticket stays')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'ticket in progress is hidden')
  await view.unmount()
})

test('the search matches title, key and project', async () => {
  const { view } = await mountBoard()
  await view.type({ type: 'Input' }, 'gh-91')
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'found by key, ignoring case')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'other tickets are hidden')
  await view.type({ type: 'Input' }, 'kein Treffer', { replace: true })
  assert.ok(view.find({ type: 'EmptyState', label: 'Keine Tickets gefunden' }))
  await view.unmount()
})

test('a row spells out state and age first, then project, key and parent', async () => {
  const { view } = await mountBoard()
  const working = view.find({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.match(String(working?.props.description), /^arbeitet · gestern · typo3-ext-demo · GH-88/, 'state is text, not only an icon')
  const child = rows(view, WAITING_TITLE).at(-1)
  assert.match(String(child?.props.description), /Teil von DEMO-400/)
  assert.notEqual(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })?.props.icon, 'check', 'unread is not drawn as done')
  assert.ok(view.find({ type: 'ListItem', label: 'Sitemap ohne Archivseiten' })?.props.description?.toString().includes('Branch gemergt'))
  await view.unmount()
})

test('pressing a row opens its details and Back returns to the list', async () => {
  const { view } = await mountBoard()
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
  const { view, acts, host } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  const requirements = view.find({ type: 'KeyValue', label: 'Anforderungen' })?.props.items as { label: string; value: string }[]
  assert.deepEqual(requirements?.[0], { label: 'erledigt', value: 'Rector-Regeln für PHP 8.4 ergänzen', tone: 'success' }, 'checkbox state is spelled out')
  assert.equal(requirements?.at(-1)?.label, 'offen')
  assert.ok(view.find({ text: /Rector meldet 12 Stellen/ }), 'latest finding')
  assert.ok(view.find({ text: /Bitte auch 8.3 weiter unterstützen/ }), 'latest tracker comment')
  await view.press({ type: 'ListItem', label: /^läuft/ })
  assert.deepEqual(acts.at(-1), { kind: 'jump-to-agent', workspaceId: 'ws-GH-88' })
  await view.press({ type: 'ListItem', label: /^\d{4}-/ })
  assert.deepEqual(acts.at(-1), { kind: 'resume-session', workspaceId: 'ws-GH-88', sessionId: '0d93be52' })
  await view.press({ type: 'Button', text: 'Im Browser öffnen' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://github.com/example/typo3-ext-demo/issues/88' }])
  await view.unmount()
})

test('details of a ticket without tracker or sessions leave those parts out', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Cache-Schicht vereinfachen' })
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ type: 'Heading', text: 'Cache-Schicht vereinfachen' }), 'details are open')
  assert.ok(view.find({ type: 'Button', text: 'Dokument öffnen' }), 'document action is always there')
  assert.equal(view.findAll({ type: 'Button', text: 'Im Browser öffnen' }).length, 0)
  assert.equal(view.findAll({ type: 'Heading', text: 'Sessions' }).length, 0)
  await view.unmount()
})

test('a finished agent is not shown as running in the details', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })
  assert.equal(view.findAll({ type: 'ListItem', label: /^läuft/ }).length, 0, 'unread means the agent is done')
  assert.match(String(view.find({ type: 'ListItem', label: /^\d{4}-/ })?.props.description), /^Fortsetzen/, 'the row says what pressing does')
  await view.unmount()
})

test('the status filter narrows the folded sections too and their rows open details', async () => {
  const { view } = await mountBoard()
  await view.select({ type: 'Select', label: 'Status' }, 'analysis')
  assert.ok(view.find({ type: 'Collapsible', label: 'Ruhend (1)' }), 'only the dormant analysis ticket')
  assert.equal(view.findAll({ type: 'Collapsible', label: /^Status prüfen/ }).length, 0, 'unknown status has no place under a chosen status')
  await view.toggle({ type: 'Collapsible', label: 'Ruhend (1)' })
  await view.press({ type: 'ListItem', label: 'CI auf neue Runner umstellen' })
  assert.ok(view.find({ type: 'Heading', text: 'CI auf neue Runner umstellen' }))
  await view.unmount()
})

test('the detail actions reach the worker with the workspace of the ticket and its document', async () => {
  const { view, acts } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Workspace öffnen' })
  await view.press({ type: 'Button', text: 'Dokument öffnen' })
  assert.deepEqual(acts, [
    { kind: 'open-workspace', workspaceId: 'ws-GH-88' },
    { kind: 'open-document', workspaceId: 'ws-main-typo3-ext-demo', path: '/sites/typo3-ext-demo/.issues/GH-88.md' }
  ])
  await view.unmount()
})

test('a failed action shows the reason the worker gave', async () => {
  const { view } = await mountBoard({ ok: false, message: 'Session unbekannt' })
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Workspace öffnen' })
  assert.ok(view.find({ type: 'Callout', label: 'Session unbekannt' }))
  await view.unmount()
})

test('a board the worker cannot load shows the reason and a retry', async () => {
  const host = mockHost({ requests: { 'board.load': () => { throw new Error('Worker nicht erreichbar') } } })
  const view = await mount(panel, { host })
  await view.settled()
  assert.ok(view.find({ type: 'Callout', label: /^Issues nicht geladen: .*Worker nicht erreichbar/ }))
  assert.ok(view.find({ type: 'Button', text: 'Erneut laden' }))
  await view.unmount()
})

test('an unreadable project is named', async () => {
  const { view } = await mountBoard()
  assert.ok(view.find({ type: 'Callout', label: 'kunde-portal: Issues nicht lesbar' }))
  await view.unmount()
})

test('without any document the panel points to /i:new instead of the filters', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'board.load': { issues: [], unreadable: [] } } }) })
  await view.settled()
  assert.ok(view.find({ type: 'EmptyState', label: 'Noch keine Issue-Dokumente' }))
  assert.equal(view.findAll({ type: 'Button', text: 'Filter zurücksetzen' }).length, 0)
  await view.unmount()
})

test('a reload that fails after a successful load says so above the old list', async () => {
  let calls = 0
  const host = mockHost({ requests: { 'board.load': () => { calls++; if (calls > 1) throw new Error('Zeitüberschreitung'); return sampleBoard } } })
  const view = await mount(panel, { host })
  await view.settled()
  await view.press({ type: 'IconButton', label: 'Issues neu laden' })
  await view.settled()
  assert.ok(view.find({ type: 'Callout', label: /^Issues nicht neu geladen: .*Zeitüberschreitung/ }))
  assert.ok(view.find({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' }), 'the old list stays')
  await view.unmount()
})

test('an action whose request fails shows the reason instead of nothing', async () => {
  const host = mockHost({ requests: { 'board.load': sampleBoard, 'board.act': () => { throw new Error('Worker neu gestartet') } } })
  const view = await mount(panel, { host })
  await view.settled()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Workspace öffnen' })
  assert.ok(view.find({ type: 'Callout', label: /Worker neu gestartet/ }))
  await view.unmount()
})

test('the empty board can be reloaded', async () => {
  const view = await mount(panel, { host: mockHost({ requests: { 'board.load': { issues: [], unreadable: [] } } }) })
  await view.settled()
  assert.ok(view.find({ type: 'Button', text: 'Neu laden' }))
  await view.unmount()
})

test('only a web address gets the browser button', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => ({ ...i, url: 'file:///Applications/Calculator.app' })) }
  const view = await mount(panel, { host: mockHost({ requests: { 'board.load': board } }) })
  await view.settled()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.equal(view.findAll({ type: 'Button', text: 'Im Browser öffnen' }).length, 0)
  await view.unmount()
})

test('a waiting ticket without a workspace says why its row cannot be pressed', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => ({ ...i, workspaceId: null })) }
  const view = await mount(panel, { host: mockHost({ requests: { 'board.load': board } }) })
  await view.settled()
  const [row] = rows(view, WAITING_TITLE)
  assert.match(String(row.props.description), /^Kein Orca-Workspace/)
  await view.unmount()
})
