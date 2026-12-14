import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { BoardAction, SessionAgent } from './protocol'
import { sampleBoard } from './sample'
import { chooseProject, loadTracker, selectIssue } from './model'

// The panel against a stand-in worker that answers with the sample board and records each action.
async function mountBoard(answer: { ok: boolean; message?: string } = { ok: true }, board = sampleBoard, agents: SessionAgent[] = [], tracker: unknown = { tickets: [], failed: [], truncated: false, workspaceId: null }) {
  const acts: BoardAction[] = []
  const asked: unknown[] = []
  const trackerAsked: unknown[] = []
  const host = mockHost({
    requests: {
      'board.load': board,
      'board.act': (action: BoardAction) => { acts.push(action); return answer },
      'board.sessions': (input: unknown) => { asked.push(input); return { agents } },
      'board.tracker': (input: unknown) => {
        trackerAsked.push(input)
        if (tracker instanceof Error) throw tracker
        return tracker
      }
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  return { view, acts, host, asked, trackerAsked }
}

const agent = (sessionId: string, state: SessionAgent['state'], terminalId = 't-gh'): SessionAgent => ({ workspaceId: 'ws-GH-88', terminalId, state, sessionId })

const WAITING_TITLE = 'Formular-Validierung im Checkout'
const rows = (view: Awaited<ReturnType<typeof mount>>, label: string) => view.findAll({ type: 'ListItem', label })
const SHOW_FILTERS = 'Suche und Status einblenden'
const waitingCallout = (view: Awaited<ReturnType<typeof mount>>) => view.find({ type: 'Callout', label: 'Claude wartet auf deine Antwort' })
const calloutText = (view: Awaited<ReturnType<typeof mount>>) => {
  const callout = waitingCallout(view)
  return view.findAll({ type: 'Text' }).filter(x => callout && x.path.startsWith(`${callout.path}/`)).map(x => x.text).join(' | ')
}
const inList = (view: Awaited<ReturnType<typeof mount>>, list: string) => {
  const section = view.find({ type: 'List', label: list })
  return section ? view.findAll({ type: 'ListItem' }).filter(r => r.path.startsWith(`${section.path}/`)).map(r => r.props.title) : []
}
const HIDE_FILTERS = 'Suche und Status ausblenden'
const FOLLOW_OFF = 'Projekt vom Workspace lösen'
const FOLLOW_ON = 'Projekt dem Workspace folgen lassen'

test('renders without errors or warnings, with waiting section, unknown status and dormant tickets', async () => {
  const { view } = await mountBoard()
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [], 'Orca drops nothing it would warn about')
  assert.ok(waitingCallout(view), 'the waiting ticket stands on top, as the next thing to do')
  assert.equal(rows(view, WAITING_TITLE).length, 0, 'and not a second time in the list')
  assert.ok(view.find({ type: 'Collapsible', label: 'Status prüfen (1)' }), 'unknown status is listed separately')
  assert.ok(view.find({ type: 'Collapsible', label: 'Erledigt und ruhend (5)' }), 'done and old tickets are folded away')
  await view.unmount()
})

test('the project filter narrows the list but the waiting ticket on top keeps all projects', async () => {
  const { view } = await mountBoard()
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-kunde-website')
  assert.match(calloutText(view), new RegExp(WAITING_TITLE), 'the waiting ticket of another project stays on top')
  assert.ok(view.find({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' }), 'ticket from the chosen project stays')
  await view.unmount()
})

test('the status filter shows only that status', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'IconButton', label: SHOW_FILTERS })
  await view.select({ type: 'Select', label: 'Status' }, 'in-review')
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'review ticket stays')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'ticket in progress is hidden')
  await view.unmount()
})

test('the search matches title, key and project', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'IconButton', label: SHOW_FILTERS })
  await view.type({ type: 'Input' }, 'gh-91')
  assert.ok(view.find({ type: 'ListItem', label: 'README überarbeiten' }), 'found by key, ignoring case')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0, 'other tickets are hidden')
  await view.type({ type: 'Input' }, 'kein Treffer', { replace: true })
  assert.ok(view.find({ type: 'EmptyState', label: 'Keine Tickets gefunden' }))
  await view.unmount()
})

test('a row says key, the one reason for its band, and the project last', async () => {
  const { view } = await mountBoard()
  const description = (title: string) => String(view.find({ type: 'ListItem', label: title })?.props.description)
  assert.equal(description('PHP 8.4 Kompatibilität'), 'GH-88 · Agent arbeitet · In Arbeit · typo3-ext-demo')
  assert.equal(description('Cache-Tags für die News-Liste'), 'DEMO-405 · Antwort ungelesen · Im Review · kunde-website')
  assert.equal(description('Sitemap ohne Archivseiten'), 'DEMO-398 · In Arbeit, kein Agent · kunde-website', 'a worktree without an agent says so')
  assert.match(description('Import aus dem Altsystem'), /^DEMO-420 · Analyse · (heute|gestern|vor \d+ Tagen) · kunde-website$/, 'not started yet: status and age')
  await view.unmount()
})

test('the list has three bands: what needs you, what runs, what comes next', async () => {
  const { view } = await mountBoard()
  assert.deepEqual(inList(view, 'Braucht dich'), ['Cache-Tags für die News-Liste'], 'an unread answer needs you')
  assert.deepEqual(inList(view, 'In Arbeit'), ['PHP 8.4 Kompatibilität', 'Sitemap ohne Archivseiten'], 'an agent works, or the issue has its own worktree')
  assert.deepEqual(inList(view, 'Als Nächstes').sort(), ['Cache-Schicht vereinfachen', 'Import aus dem Altsystem', 'README überarbeiten'], 'no worktree yet')
  assert.equal(rows(view, 'Footer-Links korrigieren').length, 0, 'a done ticket is folded away')
  assert.equal(view.find({ type: 'List', label: 'Agent aktiv' }), null, 'no status sections any more')
  await view.unmount()
})

test('Als Nächstes says what a press does for a row without a worktree', async () => {
  const { view } = await mountBoard()
  assert.ok(view.find({ type: 'Text', text: 'Noch ohne Worktree. Ein Klick führt zum Anlegen.' }))
  await view.unmount()
})

test('Als Nächstes shows five rows and folds the rest behind a button', async () => {
  const readme = sampleBoard.issues.find(i => i.title === 'README überarbeiten')!
  const extra = [1, 2, 3, 4, 5].map(n => ({ ...readme, key: `DEMO-9${n}`, title: `Zusatz ${n}` }))
  const { view } = await mountBoard(undefined, { ...sampleBoard, issues: [...sampleBoard.issues, ...extra] })
  assert.equal(inList(view, 'Als Nächstes').length, 5)
  assert.ok(view.find({ type: 'Badge', text: '8' }), 'the count still names every row')
  await view.press({ type: 'Button', text: '3 weitere zeigen' })
  assert.equal(inList(view, 'Als Nächstes').length, 8)
  await view.press({ type: 'Button', text: 'Weniger zeigen' })
  assert.equal(inList(view, 'Als Nächstes').length, 5)
  await view.unmount()
})

test('Als Nächstes without more than five rows has no fold button', async () => {
  const { view } = await mountBoard()
  assert.equal(view.find({ type: 'Button', text: /weitere zeigen/ }), null)
  await view.unmount()
})

test('a second waiting ticket stands under Braucht dich, also from another project than the chosen one', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => (i.key === 'DEMO-420' ? { ...i, live: 'waiting' as const, updated: '2000-01-01' } : i)) }
  const { view } = await mountBoard(undefined, board)
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  assert.match(calloutText(view), new RegExp(WAITING_TITLE), 'the more recent one on top')
  assert.deepEqual(inList(view, 'Braucht dich'), ['Import aus dem Altsystem'])
  assert.equal(view.find({ type: 'ListItem', label: 'Import aus dem Altsystem' })?.props.description, 'DEMO-420 · Claude wartet · kunde-website')
  await view.unmount()
})

test('the waiting ticket on top jumps to its agent or opens its details', async () => {
  const { view, acts } = await mountBoard()
  assert.match(calloutText(view), /^DEMO-412 · Formular-Validierung im Checkout · kunde-shop/)
  await view.press({ type: 'Button', text: 'Zum Agenten' })
  assert.deepEqual(acts, [{ kind: 'jump-to-agent', workspaceId: 'ws-DEMO-412' }])
  await view.press({ type: 'Button', text: 'Details' })
  assert.ok(view.find({ type: 'Heading', text: WAITING_TITLE }))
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

test('details list the open requirements, fold the rest away and offer the tracker', async () => {
  const { view, acts, host } = await mountBoard(undefined, sampleBoard, [agent('e81a4c07-5d1e-4a8b-9c3f-0123456789ab', 'working')])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  const checklist = String(view.find({ type: 'Markdown' })?.props.content)
  assert.match(checklist, /^- \S/, 'open requirements are list items')
  assert.ok(!/Rector-Regeln für PHP 8.4 ergänzen/.test(checklist), 'done ones are not in the open list')
  assert.ok(view.find({ type: 'Collapsible', label: 'Erledigt (1)' }), 'done ones are folded away')
  assert.notEqual(view.find({ type: 'Collapsible', label: 'Letzte Erkenntnis' })?.props.defaultOpen, true, 'the latest finding is folded away')
  await view.toggle({ type: 'Collapsible', label: 'Letzte Erkenntnis' })
  assert.ok(view.find({ text: /Rector meldet 12 Stellen/ }))
  await view.toggle({ type: 'Collapsible', label: 'Tracker-Kommentar' })
  assert.ok(view.find({ text: /Bitte auch 8.3 weiter unterstützen/ }))
  assert.match(String(view.find({ type: 'ListItem', label: /e81a4c07/ })?.props.title), /^Arbeitet · /, 'a working session is shown without unfolding, its id matched by prefix, state first')
  await view.press({ type: 'ListItem', label: /e81a4c07/ })
  assert.deepEqual(acts.at(-1), { kind: 'focus-terminal', terminalId: 't-gh' }, 'a session with a terminal jumps to exactly that terminal')
  await view.press({ type: 'ListItem', label: /0d93be52/ })
  assert.deepEqual(acts.at(-1), { kind: 'resume-session', workspaceId: 'ws-GH-88', sessionId: '0d93be52' })
  await view.press({ type: 'Button', text: 'Ticket' })
  assert.deepEqual(host.callsOf('shell.openExternal'), [{ url: 'https://github.com/example/typo3-ext-demo/issues/88' }])
  await view.unmount()
})

test('the source note of a requirement stays in the document, not in the list', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => ({ ...i, requirements: [{ text: 'Logo im Header (Quelle: Kommentar 27.11.)', checked: false }] })) }
  const { view } = await mountBoard(undefined, board)
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.equal(view.find({ type: 'Markdown' })?.props.content, '- Logo im Header')
  await view.unmount()
})

test('details of a ticket without tracker or sessions leave those parts out', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Cache-Schicht vereinfachen' })
  assert.deepEqual(view.errors, [])
  assert.ok(view.find({ type: 'Heading', text: 'Cache-Schicht vereinfachen' }), 'details are open')
  assert.ok(view.find({ type: 'Button', text: 'Dokument' }), 'the document action is there when the document has a path')
  assert.equal(view.findAll({ type: 'Button', text: 'Ticket' }).length, 0)
  assert.equal(view.findAll({ type: 'Collapsible', label: /^Sessions/ }).length, 0)
  await view.unmount()
})

test('a session no Orca terminal runs offers to resume it', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })
  await view.toggle({ type: 'Collapsible', label: 'Sessions (1)' })
  const row = view.find({ type: 'ListItem', label: /5f20c8e3/ })
  assert.match(String(row?.props.title), /^Nicht offen · /)
  assert.match(String(row?.props.description), /^Fortsetzen · /, 'the row says what pressing does')
  await view.unmount()
})

test('an agent of the same session in another workspace, or a too short id, does not count', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => i.key === 'GH-88' ? { ...i, live: undefined, sessions: [{ ...i.sessions[0], id: '' }, i.sessions[1]] } : i) }
  const elsewhere = { ...agent('e81a4c07-2222', 'working', 't-x'), workspaceId: 'ws-other' }
  const { view } = await mountBoard(undefined, JSON.parse(JSON.stringify(board)), [elsewhere, agent('0d93be52-1111', 'working', 't-y')])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.toggle({ type: 'Collapsible', label: 'Sessions (2)' })
  const titles = view.findAll({ type: 'ListItem', label: /· \d{4}-/ }).map(r => String(r.props.title))
  assert.ok(titles.every(t => t.startsWith('Nicht offen')), titles.join(' | '))
  await view.unmount()
})

test('a running agent Orca reports without a session id is reached, never resumed again', async () => {
  const { view, acts } = await mountBoard(undefined, sampleBoard, [{ ...agent('', 'working', 't-anon'), sessionId: null }])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  const newest = view.find({ type: 'ListItem', label: /e81a4c07/ })
  assert.match(String(newest?.props.title), /^Agent läuft · /)
  await view.press({ type: 'ListItem', label: /e81a4c07/ })
  assert.deepEqual(acts.at(-1), { kind: 'jump-to-agent', workspaceId: 'ws-GH-88' })
  await view.unmount()
})

test('a running agent without a session id in the issue workspace is reached, also when the sessions resume elsewhere', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => i.key === 'GH-88' ? { ...i, sessions: i.sessions.map(s => ({ ...s, workspaceId: 'ws-main' })) } : i) }
  const { view, asked } = await mountBoard(undefined, board, [{ ...agent('', 'working', 't-anon'), sessionId: null }])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.deepEqual(asked.at(-1), { workspaceIds: ['ws-main', 'ws-GH-88'] }, 'the issue workspace is asked too')
  assert.match(String(view.find({ type: 'ListItem', label: /e81a4c07/ })?.props.title), /^Agent läuft · /)
  await view.unmount()
})

test('a running agent without a session id where the newest session resumes is reached there', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => i.key === 'GH-88' ? { ...i, sessions: i.sessions.map(s => ({ ...s, workspaceId: 'ws-main' })) } : i) }
  const { view, acts } = await mountBoard(undefined, board, [{ ...agent('', 'working', 't-anon'), workspaceId: 'ws-main', sessionId: null }])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.match(String(view.find({ type: 'ListItem', label: /e81a4c07/ })?.props.title), /^Agent läuft · /)
  await view.press({ type: 'ListItem', label: /e81a4c07/ })
  assert.deepEqual(acts.at(-1), { kind: 'jump-to-agent', workspaceId: 'ws-main' })
  await view.unmount()
})

test('the newest session offers to resume when every agent in the workspace has its own session', async () => {
  const { view, acts } = await mountBoard(undefined, sampleBoard, [agent('ffffffff-other', 'working', 't-other')])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'ListItem', label: /e81a4c07/ })
  assert.deepEqual(acts.at(-1), { kind: 'resume-session', workspaceId: 'ws-GH-88', sessionId: 'e81a4c07' })
  await view.unmount()
})

test('a late answer for an issue no longer open does not replace the sessions of the open one', async () => {
  let release: () => void = () => {}
  const host = mockHost({
    requests: {
      'board.load': sampleBoard,
      'board.sessions': (input: { workspaceIds: string[] }) => input.workspaceIds.includes('ws-GH-88')
        ? new Promise(resolve => { release = () => resolve({ agents: [agent('e81a4c07-2222', 'working')] }) })
        : { agents: [{ workspaceId: 'ws-DEMO-405', terminalId: 't-demo', state: 'working', sessionId: '5f20c8e3-3333' }] }
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  const issue = (key: string) => sampleBoard.issues.find(i => i.key === key)!
  selectIssue(issue('GH-88'))
  selectIssue(issue('DEMO-405'))
  await new Promise(resolve => setTimeout(resolve, 0))
  release()
  await view.settled()
  await view.toggle({ type: 'Collapsible', label: 'Sessions (1)' })
  assert.match(String(view.find({ type: 'ListItem', label: /5f20c8e3/ })?.props.title), /^Arbeitet · /, 'the answer for GH-88 came last but does not erase this agent')
  await view.unmount()
})

test('the status filter narrows the folded sections too and their rows open details', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'IconButton', label: SHOW_FILTERS })
  await view.select({ type: 'Select', label: 'Status' }, 'analysis')
  assert.ok(view.find({ type: 'Collapsible', label: 'Erledigt und ruhend (1)' }), 'only the dormant analysis ticket')
  assert.equal(view.findAll({ type: 'Collapsible', label: /^Status prüfen/ }).length, 0, 'unknown status has no place under a chosen status')
  await view.toggle({ type: 'Collapsible', label: 'Erledigt und ruhend (1)' })
  await view.press({ type: 'ListItem', label: 'CI auf neue Runner umstellen' })
  assert.ok(view.find({ type: 'Heading', text: 'CI auf neue Runner umstellen' }))
  await view.unmount()
})

test('the detail actions reach the worker with the workspace of the ticket and its document', async () => {
  const { view, acts } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Zum Agenten' })
  await view.press({ type: 'Button', text: 'Worktree' })
  await view.press({ type: 'Button', text: 'Dokument' })
  assert.deepEqual(acts, [
    { kind: 'jump-to-agent', workspaceId: 'ws-GH-88' },
    { kind: 'open-workspace', workspaceId: 'ws-GH-88' },
    { kind: 'open-document', workspaceId: 'ws-main-typo3-ext-demo', path: '.issues/GH-88.md' }
  ])
  await view.unmount()
})

test('one solid action per ticket: the agent while one runs, else its worktree; without one the main checkout says what it is', async () => {
  const { view } = await mountBoard()
  const actions = async (title: string) => {
    await view.press({ type: 'ListItem', label: title })
    const found = view.findAll({ type: 'Button' }).filter(b => ['Zum Agenten', 'Worktree', 'Haupt-Checkout'].includes(b.text)).map(b => `${b.text}:${b.props.variant}`)
    await view.press({ type: 'Button', text: 'Zurück zur Liste' })
    return found
  }
  assert.deepEqual(await actions('PHP 8.4 Kompatibilität'), ['Zum Agenten:solid', 'Worktree:outline'])
  assert.deepEqual(await actions('Sitemap ohne Archivseiten'), ['Worktree:solid'])
  assert.deepEqual(await actions('Import aus dem Altsystem'), ['Haupt-Checkout:outline'], 'no worktree yet: never call the main checkout one')
  await view.unmount()
})

test('a failed action shows the reason the worker gave', async () => {
  const { view } = await mountBoard({ ok: false, message: 'Session unbekannt' })
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.press({ type: 'Button', text: 'Worktree' })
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
  await view.press({ type: 'Button', text: 'Worktree' })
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
  const { view } = await mountBoard(undefined, board)
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.equal(view.findAll({ type: 'Button', text: 'Ticket' }).length, 0)
  await view.unmount()
})

test('a waiting ticket without a workspace says why its agent cannot be reached', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => ({ ...i, workspaceId: null })) }
  const { view } = await mountBoard(undefined, board)
  assert.match(calloutText(view), /Kein Orca-Workspace gefunden/)
  assert.equal(view.find({ type: 'Button', text: 'Zum Agenten' })?.props.disabled, true)
  await view.unmount()
})

test('the project filter follows the focused workspace, a manual choice holds until the next focus change', async () => {
  const { view } = await mountBoard()
  await view.post('board.focus', { projectId: 'p-kunde-website' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-kunde-website')
  assert.match(calloutText(view), new RegExp(WAITING_TITLE), 'the waiting ticket on top still comes from any project')
  await view.select({ type: 'Select', label: 'Projekt' }, 'all')
  await view.post('board.changed', {})
  await view.settled()
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'all', 'a reload keeps the manual choice')
  await view.post('board.focus', { projectId: 'p-typo3-ext-demo' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-typo3-ext-demo')
  await view.unmount()
})

test('switched off, the project filter ignores focus changes; switched on again, it takes the focused project', async () => {
  let focused: string | null = null
  const host = mockHost({ requests: { 'board.load': sampleBoard, 'board.focused': () => ({ projectId: focused }), 'board.tracker': { tickets: [], failed: [], truncated: false, workspaceId: null } } })
  const view = await mount(panel, { host })
  await view.settled()
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-kunde-shop')
  await view.press({ type: 'IconButton', label: FOLLOW_OFF })
  assert.ok(view.find({ type: 'IconButton', label: FOLLOW_ON }), 'the button now offers to follow again')
  await view.post('board.focus', { projectId: 'p-kunde-website' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-kunde-shop')
  focused = 'p-kunde-website'
  await view.press({ type: 'IconButton', label: FOLLOW_ON })
  await view.settled()
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-kunde-website')
  await view.unmount()
})

test('switched off, a reopened panel keeps the chosen project instead of the focused one', async () => {
  const host = mockHost({ requests: { 'board.load': sampleBoard, 'board.focused': { projectId: 'p-kunde-website' }, 'board.tracker': { tickets: [], failed: [], truncated: false, workspaceId: null } } })
  const view = await mount(panel, { host, persisted: { plugin: { followFocus: false, projectFilter: 'p-kunde-shop' } } })
  await view.settled()
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-kunde-shop')
  await view.unmount()
})

test('switched on again while no project has the focus, the filter shows all projects', async () => {
  const host = mockHost({ requests: { 'board.load': sampleBoard, 'board.focused': { projectId: null }, 'board.tracker': { tickets: [], failed: [], truncated: false, workspaceId: null } } })
  const view = await mount(panel, { host, persisted: { plugin: { followFocus: false, projectFilter: 'p-kunde-shop' } } })
  await view.settled()
  await view.press({ type: 'IconButton', label: FOLLOW_ON })
  await view.settled()
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'all')
  await view.unmount()
})

test('a focused project without documents shows all projects, an open detail view stays open', async () => {
  const { view } = await mountBoard()
  await view.post('board.focus', { projectId: 'p-ohne-issues' })
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'all')
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.post('board.focus', { projectId: 'p-kunde-website' })
  assert.ok(view.find({ type: 'Heading', text: 'PHP 8.4 Kompatibilität' }), 'details stay open')
  await view.unmount()
})

test('a panel opened after the focus change starts filtered to the focused project', async () => {
  const host = mockHost({ requests: { 'board.load': sampleBoard, 'board.focused': { projectId: 'p-kunde-shop' } } })
  const view = await mount(panel, { host })
  await view.settled()
  assert.equal(view.valueOf({ type: 'Select', label: 'Projekt' }), 'p-kunde-shop')
  await view.unmount()
})

test('a list row leaves out that a document is local, the details say it', async () => {
  const { view } = await mountBoard()
  assert.ok(!/lokal/.test(String(view.find({ type: 'ListItem', label: 'Cache-Schicht vereinfachen' })?.props.description)), 'the details say it')
  assert.ok(!/lokal/.test(String(view.find({ type: 'ListItem', label: 'Import aus dem Altsystem' })?.props.description)))
  await view.unmount()
})

test('Stand has one row per source: the document, the tracker by its name, the worktree and the agent', async () => {
  const { view } = await mountBoard()
  const stand = async (title: string) => {
    await view.press({ type: 'ListItem', label: title })
    const items = view.find({ type: 'KeyValue', label: 'Stand' })?.props.items as { label: string; value: string }[]
    await view.press({ type: 'Button', text: 'Zurück zur Liste' })
    return Object.fromEntries(items.filter(i => ['Dokument', 'Jira', 'GitHub', 'Tracker', 'Worktree', 'Agent'].includes(i.label)).map(i => [i.label, i.value]))
  }
  assert.deepEqual(await stand('PHP 8.4 Kompatibilität'), { Dokument: 'In Arbeit', GitHub: 'open', Worktree: 'feature/GH-88-php84', Agent: 'arbeitet' })
  assert.deepEqual(await stand('Sitemap ohne Archivseiten'), { Dokument: 'In Arbeit', Jira: 'nicht abgeglichen', Worktree: 'bugfix/DEMO-398-sitemap-archive (gemergt)' })
  assert.deepEqual(await stand('Cache-Schicht vereinfachen'), { Dokument: 'In Arbeit', Tracker: 'keiner, nur lokal', Worktree: 'keiner' })
  await view.unmount()
})

test('a branch without a worktree of its own is named, but not as the worktree', async () => {
  const board = { ...sampleBoard, issues: sampleBoard.issues.map(i => (i.key === 'DEMO-420' ? { ...i, branch: 'feature/DEMO-420-import' } : i)) }
  const { view } = await mountBoard(undefined, board)
  await view.press({ type: 'ListItem', label: 'Import aus dem Altsystem' })
  const items = view.find({ type: 'KeyValue', label: 'Stand' })?.props.items as { label: string; value: string }[]
  assert.equal(items.find(i => i.label === 'Worktree')?.value, 'keiner, Branch feature/DEMO-420-import')
  await view.unmount()
})

test('a row carries an icon for an agent state or a worktree, a plus when it has neither; only Braucht dich counts in the warning tone', async () => {
  const { view } = await mountBoard()
  const iconOf = (title: string) => view.find({ type: 'ListItem', label: title })?.props.icon
  for (const title of ['Import aus dem Altsystem', 'Cache-Schicht vereinfachen', 'README überarbeiten']) assert.equal(iconOf(title), 'add', title)
  assert.equal(iconOf('PHP 8.4 Kompatibilität'), 'agent')
  assert.equal(iconOf('Cache-Tags für die News-Liste'), 'info')
  assert.equal(iconOf('Sitemap ohne Archivseiten'), 'branch')
  const toneOf = (label: string) => {
    const heading = view.find({ type: 'Heading', text: new RegExp(`^${label}`) })
    return view.findAll({ type: 'Badge' }).find(b => heading && b.path.startsWith(`${heading.path}/`))?.props.tone
  }
  assert.deepEqual(['Braucht dich', 'In Arbeit', 'Als Nächstes'].map(toneOf), ['warning', 'neutral', 'neutral'])
  await view.unmount()
})

test('the filter bar is one row: project, follow, filters and reload; search and status wait behind the filter button', async () => {
  const { view } = await mountBoard()
  assert.equal(view.find({ type: 'Select', label: 'Projekt' })?.props.labelHidden, true, 'the chosen project names the field')
  for (const label of [FOLLOW_OFF, SHOW_FILTERS, 'Issues neu laden']) assert.ok(view.find({ type: 'IconButton', label }), label)
  assert.equal(view.find({ type: 'Input' }), null, 'no search field until asked for')
  assert.equal(view.find({ type: 'Select', label: 'Status' }), null, 'no status filter until asked for')
  assert.equal(view.find({ type: 'Switch' }), null, 'following the workspace is a button in the row, not a switch below it')
  await view.unmount()
})

test('shown, search and status keep their visible labels; hidden again, they stop narrowing the list', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'IconButton', label: SHOW_FILTERS })
  for (const target of [{ type: 'Input', label: 'Tickets durchsuchen' }, { type: 'Select', label: 'Status' }]) {
    const control = view.find(target)
    assert.ok(control, target.label)
    assert.notEqual(control.props.labelHidden, true, target.label)
  }
  await view.type({ type: 'Input', label: 'Tickets durchsuchen' }, 'gh-91')
  await view.select({ type: 'Select', label: 'Status' }, 'in-review')
  assert.equal(rows(view, 'PHP 8.4 Kompatibilität').length, 0)
  await view.press({ type: 'IconButton', label: HIDE_FILTERS })
  assert.equal(view.find({ type: 'Input' }), null)
  assert.ok(rows(view, 'PHP 8.4 Kompatibilität').length > 0, 'a hidden filter narrows nothing')
  await view.press({ type: 'IconButton', label: SHOW_FILTERS })
  assert.equal(view.valueOf({ type: 'Input', label: 'Tickets durchsuchen' }), '', 'shown again, the search starts empty')
  assert.equal(view.valueOf({ type: 'Select', label: 'Status' }), 'all')
  await view.unmount()
})

test('heading levels never skip one: list sections are level 2, in the details the title is 2 and its parts 3', async () => {
  const { view } = await mountBoard()
  const levels = () => view.findAll({ type: 'Heading' }).map(h => h.props.level)
  assert.ok(levels().length > 0)
  assert.deepEqual([...new Set(levels())], [2], 'list sections')
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.deepEqual(levels(), [2, 3], 'title, then requirements')
  await view.unmount()
})

test('the details draw the next step as an accent callout and the actions with icons', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  const next = view.find({ type: 'Callout', label: 'Weiter' })
  assert.equal(next?.props.tone, 'accent')
  assert.ok(view.find({ text: 'Rector-Lauf auswerten' }))
  assert.deepEqual(['Zum Agenten', 'Worktree', 'Dokument', 'Ticket'].map(text => view.find({ type: 'Button', text })?.props.icon), ['agent', 'branch', 'file-text', 'open-external'])
  await view.unmount()
})

test('complete requirements count in green, open ones stay neutral', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  assert.equal(view.find({ type: 'Badge', text: '1 von 4' })?.props.tone, 'neutral')
  await view.press({ type: 'Button', text: 'Zurück zur Liste' })
  await view.press({ type: 'ListItem', label: 'Sitemap ohne Archivseiten' })
  assert.equal(view.find({ type: 'Badge', text: '4 von 4' })?.props.tone, 'success')
  await view.unmount()
})

test('each session shows its own agent state, asked only for the workspaces of its sessions', async () => {
  const { view, asked } = await mountBoard(undefined, sampleBoard, [agent('0d93be52-1111', 'blocked', 't-old'), agent('e81a4c07-2222', 'done', 't-new')])
  await view.press({ type: 'ListItem', label: 'PHP 8.4 Kompatibilität' })
  await view.settled()
  assert.deepEqual(asked.at(-1), { workspaceIds: ['ws-GH-88'] })
  const titleOf = (id: RegExp) => String(view.find({ type: 'ListItem', label: id })?.props.title)
  assert.match(titleOf(/0d93be52/), /^Wartet auf dich · /)
  assert.match(titleOf(/e81a4c07/), /^Fertig · /)
  assert.equal(view.find({ type: 'ListItem', label: /0d93be52/ })?.props.icon, 'bell')
  await view.unmount()
})

const TRACKER = {
  tickets: [
    { key: 'GH-88', title: 'PHP 8.4 Kompatibilität', status: 'open', url: 'https://github.com/example/typo3-ext-demo/issues/88' },
    { key: 'GH-95', title: 'Neues Ticket aus dem Tracker', status: 'open', url: 'https://github.com/example/typo3-ext-demo/issues/95' }
  ],
  failed: ['NE'],
  truncated: false,
  workspaceId: 'ws-main-demo'
}

test('a chosen project lists its open tracker tickets without a document under Als Nächstes, a row opens the form for a new worktree', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], TRACKER)
  assert.deepEqual(trackerAsked, [], 'all projects: no network call')
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  assert.deepEqual(trackerAsked, [{ projectId: 'p-typo3-ext-demo' }])
  assert.deepEqual(inList(view, 'Als Nächstes'), ['README überarbeiten', 'Neues Ticket aus dem Tracker'], 'GH-88 has a document and is listed already')
  const row = view.find({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' })
  assert.equal(row?.props.description, 'GH-95 · open · Im Tracker, ohne Dokument')
  assert.equal(row?.props.icon, 'add')
  assert.ok(view.find({ text: /Nicht abgefragt: NE/ }), 'a project the query skipped is named')
  await view.press({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' })
  assert.ok(view.find({ type: 'Heading', text: 'Neuer Worktree' }))
  assert.equal(view.valueOf({ type: 'Input', label: 'Name' }), 'GH-95-neues-ticket-aus-dem-tracker')
  await view.unmount()
})

test('the focused workspace also loads the tracker tickets of its project', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], TRACKER)
  view.post('board.focus', { projectId: 'p-typo3-ext-demo' })
  await view.settled()
  assert.deepEqual(trackerAsked, [{ projectId: 'p-typo3-ext-demo' }])
  assert.ok(view.find({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' }))
  await view.unmount()
})

test('a failed tracker query says so and can be retried', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], new Error('jira nicht erreichbar'))
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  assert.ok(view.find({ text: /Tracker nicht abgefragt: .*jira nicht erreichbar/ }))
  await view.press({ type: 'IconButton', label: 'Tracker-Tickets neu laden' })
  await view.settled()
  assert.equal(trackerAsked.length, 2)
  await view.unmount()
})

test('focusing another workspace of the chosen project asks the tracker only once', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], TRACKER)
  view.post('board.focus', { projectId: 'p-typo3-ext-demo' })
  await view.settled()
  view.post('board.focus', { projectId: 'p-typo3-ext-demo' })
  await view.settled()
  assert.equal(trackerAsked.length, 1)
  await view.unmount()
})

test('a focused project without documents is not asked: the panel shows all projects there', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], TRACKER)
  view.post('board.focus', { projectId: 'p-ohne-dokumente' })
  await view.settled()
  assert.deepEqual(trackerAsked, [])
  await view.unmount()
})

test('a slow first answer does not replace the answer of a later reload', async () => {
  let call = 0
  let failFirst: (error: Error) => void = () => {}
  const host = mockHost({
    requests: {
      'board.load': sampleBoard,
      'board.tracker': () => (++call === 1 ? new Promise((_, reject) => { failFirst = reject }) : TRACKER)
    }
  })
  const view = await mount(panel, { host })
  await view.settled()
  chooseProject('p-typo3-ext-demo')
  await loadTracker('p-typo3-ext-demo')
  failFirst(new Error('Zeitüberschreitung'))
  await view.settled()
  assert.ok(view.find({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' }))
  assert.equal(view.findAll({ text: /Tracker nicht abgefragt/ }).length, 0)
  await view.unmount()
})

test('a GitHub ticket of the own repo is listed although a document about another repo has its number', async () => {
  const board = JSON.parse(JSON.stringify(sampleBoard))
  board.issues.find((i: { key: string }) => i.key === 'GH-91').url = 'https://github.com/upstream/package/issues/91'
  const tracker = { ...TRACKER, tickets: [{ key: 'GH-91', title: 'Eigenes Issue 91', status: 'open', url: 'https://github.com/example/typo3-ext-demo/issues/91' }] }
  const { view } = await mountBoard(undefined, board, [], tracker)
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  assert.ok(view.find({ type: 'ListItem', label: 'Eigenes Issue 91' }))
  await view.unmount()
})

test('a reload keeps the section and its button, and an empty answer still offers the reload', async () => {
  const { view, trackerAsked } = await mountBoard(undefined, sampleBoard, [], { ...TRACKER, tickets: [], failed: [] })
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  await view.press({ type: 'IconButton', label: 'Tracker-Tickets neu laden' })
  await view.settled()
  assert.equal(trackerAsked.length, 2)
  assert.ok(view.find({ type: 'IconButton', label: 'Tracker-Tickets neu laden' }))
  await view.unmount()
})

test('a tracker ticket needs no workspace to start: its row opens the form also without one', async () => {
  const { view } = await mountBoard(undefined, sampleBoard, [], { ...TRACKER, workspaceId: null })
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  const row = view.find({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' })
  assert.notEqual(row?.props.disabled, true)
  await view.press({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' })
  assert.ok(view.find({ type: 'Heading', text: 'Neuer Worktree' }))
  await view.unmount()
})

test('an issue without a worktree offers one in its details; the form starts Claude with /i:update and runs the setup', async () => {
  const { view, acts } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Import aus dem Altsystem' })
  assert.equal(view.find({ type: 'Button', text: 'Worktree anlegen' })?.props.variant, 'solid', 'the one solid action of a ticket not started')
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.warnings, [])
  assert.ok(view.find({ text: 'Import aus dem Altsystem' }))
  assert.equal(view.valueOf({ type: 'Input', label: 'Name' }), 'DEMO-420-import-aus-dem-altsystem')
  assert.equal(view.valueOf({ type: 'Checkbox', label: 'Claude Code starten' }), true)
  assert.equal(view.find({ type: 'Checkbox', label: 'Claude Code starten' })?.props.description, '/i:update DEMO-420')
  assert.equal(view.valueOf({ type: 'Checkbox', label: 'Setup ausführen' }), true)
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  assert.deepEqual(acts.at(-1), { kind: 'create-workspace', projectId: 'p-kunde-website', key: 'DEMO-420', name: 'DEMO-420-import-aus-dem-altsystem', startAgent: true, runSetup: true, hasDocument: true })
  assert.ok(view.find({ type: 'Select', label: 'Projekt' }), 'created: back in the list, where the board reload moves the ticket to In Arbeit')
  await view.unmount()
})

test('the form for a tracker ticket starts /i:new; name, agent and setup can be changed', async () => {
  const { view, acts } = await mountBoard(undefined, sampleBoard, [], TRACKER)
  await view.select({ type: 'Select', label: 'Projekt' }, 'p-typo3-ext-demo')
  await view.settled()
  await view.press({ type: 'ListItem', label: 'Neues Ticket aus dem Tracker' })
  assert.equal(view.find({ type: 'Checkbox', label: 'Claude Code starten' })?.props.description, '/i:new GH-95')
  await view.type({ type: 'Input', label: 'Name' }, 'GH-95-anderer-name', { replace: true })
  await view.toggle({ type: 'Checkbox', label: 'Claude Code starten' })
  await view.toggle({ type: 'Checkbox', label: 'Setup ausführen' })
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  assert.deepEqual(acts.at(-1), { kind: 'create-workspace', projectId: 'p-typo3-ext-demo', key: 'GH-95', name: 'GH-95-anderer-name', startAgent: false, runSetup: false, hasDocument: false })
  await view.unmount()
})

test('a name a branch cannot carry is marked and blocks the button; a failed creation keeps the form and says why', async () => {
  const { view, acts } = await mountBoard({ ok: false, message: 'Branch existiert schon' })
  await view.press({ type: 'ListItem', label: 'Import aus dem Altsystem' })
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  await view.type({ type: 'Input', label: 'Name' }, 'mit leerzeichen', { replace: true })
  assert.equal(view.find({ type: 'Input', label: 'Name' })?.props.invalid, true)
  assert.equal(view.find({ type: 'Button', text: 'Worktree anlegen' })?.props.disabled, true)
  await view.type({ type: 'Input', label: 'Name' }, 'DEMO-420-import', { replace: true })
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  assert.equal(acts.length, 1)
  assert.ok(view.find({ type: 'Callout', label: 'Branch existiert schon' }))
  assert.ok(view.find({ type: 'Heading', text: 'Neuer Worktree' }), 'the form stays, with what was typed')
  assert.equal(view.valueOf({ type: 'Input', label: 'Name' }), 'DEMO-420-import')
  await view.unmount()
})

test('Abbrechen returns to the details; a ticket with a worktree offers a second one with its own name', async () => {
  const { view } = await mountBoard()
  await view.press({ type: 'ListItem', label: 'Import aus dem Altsystem' })
  await view.press({ type: 'Button', text: 'Worktree anlegen' })
  await view.press({ type: 'Button', text: 'Abbrechen' })
  assert.ok(view.find({ type: 'Heading', text: 'Import aus dem Altsystem' }), 'back in the details')
  await view.press({ type: 'Button', text: 'Zurück zur Liste' })
  await view.press({ type: 'ListItem', label: 'Sitemap ohne Archivseiten' })
  assert.equal(view.findAll({ type: 'Button', text: 'Worktree anlegen' }).length, 0)
  assert.equal(view.find({ type: 'Button', text: 'Zweiten Worktree anlegen' })?.props.variant, 'ghost')
  await view.press({ type: 'Button', text: 'Zweiten Worktree anlegen' })
  assert.equal(view.valueOf({ type: 'Input', label: 'Name' }), 'DEMO-398-sitemap-ohne-archivseiten-2')
  assert.equal(view.find({ type: 'Checkbox', label: 'Claude Code starten' })?.props.description, '/i:update DEMO-398')
  await view.unmount()
})

test('a session whose transcript is gone cannot be resumed and says so', async () => {
  const board = JSON.parse(JSON.stringify(sampleBoard))
  const demo = board.issues.find((i: { key: string }) => i.key === 'DEMO-405')
  demo.sessions = [{ ...demo.sessions[0], lost: true }]
  const { view } = await mountBoard(undefined, board)
  await view.press({ type: 'ListItem', label: 'Cache-Tags für die News-Liste' })
  await view.toggle({ type: 'Collapsible', label: 'Sessions (1)' })
  const row = view.find({ type: 'ListItem', label: /5f20c8e3/ })
  assert.equal(row?.props.disabled, true)
  assert.match(String(row?.props.description), /^Session nicht mehr auffindbar/)
  await view.unmount()
})
