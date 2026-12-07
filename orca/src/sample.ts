// Invented sample data for the mock. The real panel will get these rows from a planned `bin/i list --json`.
export type Status = 'analysis' | 'in-progress' | 'in-review' | 'done'
export type Live = 'waiting' | 'working' | 'unread'

export interface Issue {
  key: string
  title: string
  project: string
  status: string
  updated: string
  progress?: { checked: number; total: number }
  nextStep?: string
  url?: string
  parent?: string
  live?: Live
  merged?: boolean
  trackerStatus?: string
  branch?: string
  requirements?: { text: string; checked: boolean }[]
  finding?: string
  comment?: { date: string; text: string }
  sessions?: { date: string; id: string; branch: string }[]
}

// Local calendar dates, like the `updated` field the documents carry.
function ago(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const issues: Issue[] = [
  { key: 'DEMO-412', title: 'Formular-Validierung im Checkout', project: 'kunde-shop', status: 'in-progress', updated: ago(0), progress: { checked: 3, total: 5 }, nextStep: 'Fehlermeldung für das PLZ-Feld klären', url: 'https://example.atlassian.net/browse/DEMO-412', parent: 'DEMO-400', live: 'waiting',
    trackerStatus: 'In Arbeit', branch: 'feature/DEMO-412-checkout-validation',
    requirements: [
      { text: 'Pflichtfelder werden vor dem Absenden geprüft', checked: true },
      { text: 'Fehlermeldungen stehen am jeweiligen Feld', checked: true },
      { text: 'Fehler werden für Screenreader angesagt', checked: true },
      { text: 'PLZ-Prüfung für DE, AT und CH', checked: false },
      { text: 'Validierung auch ohne JavaScript serverseitig', checked: false }
    ],
    finding: 'Die PLZ-Prüfung steckt im Extbase-Validator, nicht im Frontend.',
    comment: { date: ago(1), text: 'Für AT und CH reicht vorerst eine vierstellige Prüfung.' },
    sessions: [{ date: ago(3), id: '7c1e09aa', branch: 'feature/DEMO-412-checkout-validation' }, { date: ago(0), id: 'b42f6d10', branch: 'feature/DEMO-412-checkout-validation' }] },
  { key: 'GH-88', title: 'PHP 8.4 Kompatibilität', project: 'typo3-ext-demo', status: 'in-progress', updated: ago(1), progress: { checked: 1, total: 4 }, nextStep: 'Rector-Lauf auswerten', url: 'https://github.com/example/typo3-ext-demo/issues/88', live: 'working',
    trackerStatus: 'open', branch: 'feature/GH-88-php84',
    requirements: [
      { text: 'Rector-Regeln für PHP 8.4 ergänzen', checked: true },
      { text: 'Deprecations aus dem Testlauf beheben', checked: false },
      { text: 'CI-Matrix um PHP 8.4 erweitern', checked: false },
      { text: 'Tests unter PHP 8.4 grün', checked: false }
    ],
    finding: 'Rector meldet 12 Stellen mit impliziten nullable-Parametern.',
    comment: { date: ago(2), text: 'Bitte auch 8.3 weiter unterstützen, die Extension läuft noch auf v12.' },
    sessions: [{ date: ago(5), id: '0d93be52', branch: 'feature/GH-88-php84' }, { date: ago(1), id: 'e81a4c07', branch: 'feature/GH-88-php84' }] },
  { key: 'DEMO-398', title: 'Sitemap ohne Archivseiten', project: 'kunde-website', status: 'in-progress', updated: ago(4), progress: { checked: 4, total: 4 }, url: 'https://example.atlassian.net/browse/DEMO-398', merged: true, branch: 'bugfix/DEMO-398-sitemap-archive' },
  { key: 'refactoring-cache', title: 'Cache-Schicht vereinfachen', project: 'claude-issue-tracker', status: 'in-progress', updated: ago(6), progress: { checked: 0, total: 3 }, nextStep: 'Messung vor dem Umbau' },
  { key: 'DEMO-420', title: 'Import aus dem Altsystem', project: 'kunde-website', status: 'analysis', updated: ago(2), url: 'https://example.atlassian.net/browse/DEMO-420' },
  { key: 'DEMO-405', title: 'Cache-Tags für die News-Liste', project: 'kunde-website', status: 'in-review', updated: ago(0), progress: { checked: 4, total: 4 }, url: 'https://example.atlassian.net/browse/DEMO-405', parent: 'DEMO-380', live: 'unread', sessions: [{ date: ago(0), id: '5f20c8e3', branch: 'feature/DEMO-405-news-cache-tags' }] },
  { key: 'GH-91', title: 'README überarbeiten', project: 'typo3-ext-demo', status: 'in-review', updated: ago(5), progress: { checked: 2, total: 2 }, url: 'https://github.com/example/typo3-ext-demo/issues/91' },
  { key: 'DEMO-361', title: 'Login per SSO', project: 'kunde-portal', status: 'in-review', updated: ago(8), url: 'https://example.atlassian.net/browse/DEMO-361' },
  { key: 'DEMO-390', title: 'Footer-Links korrigieren', project: 'kunde-shop', status: 'done', updated: ago(3), progress: { checked: 2, total: 2 }, url: 'https://example.atlassian.net/browse/DEMO-390' },
  { key: 'DEMO-377', title: 'Alter Termin-Export', project: 'kunde-shop', status: 'in-umsetzung', updated: ago(40) },
  { key: 'DEMO-301', title: 'Suchindex neu aufbauen', project: 'kunde-website', status: 'in-progress', updated: ago(63) },
  { key: 'DEMO-288', title: 'Newsletter-Abmeldung', project: 'kunde-shop', status: 'in-progress', updated: ago(91) },
  { key: 'GH-54', title: 'CI auf neue Runner umstellen', project: 'typo3-ext-demo', status: 'analysis', updated: ago(120) },
  { key: 'DEMO-250', title: 'Bildformate für Teaser', project: 'kunde-website', status: 'done', updated: ago(30) }
]

export const unreadableProjects = ['kunde-portal']

// Keys a Jira query would return. The real panel will ask its worker, which runs the planned `bin/i query` (#15).
// DEMO-430 and later have no local document yet.
const jiraSample = {
  sprint: ['DEMO-412', 'DEMO-398', 'DEMO-405', 'DEMO-420', 'DEMO-430', 'DEMO-431', 'DEMO-433'],
  mine: ['DEMO-412', 'DEMO-398', 'DEMO-420', 'DEMO-390', 'DEMO-430'],
  jql: ['DEMO-405', 'DEMO-420', 'DEMO-437']
}

export type JiraResult = { keys: Set<string> } | { error: string } | null

// One combined query, as `bin/i` would send it. Unbalanced quotes stand in for any query Jira rejects.
export function queryJira({ sprint, mine, jql }: { sprint: boolean; mine: boolean; jql: string }): JiraResult {
  const parts = [sprint && jiraSample.sprint, mine && jiraSample.mine, jql.trim() && jiraSample.jql].filter(p => !!p) as string[][]
  if (parts.length === 0) return null
  if (jql.split('"').length % 2 === 0) return { error: 'Jira lehnt die Abfrage ab, Liste ungefiltert' }
  return { keys: new Set(parts.reduce((acc, keys) => acc.filter(k => keys.includes(k)))) }
}

// Real rows will name their tracker; the mock derives it from the key. GH- and RM- match the Jira
// shape too, so they are checked first, as in lib/ref.js.
export function trackerOf(issue: Pick<Issue, 'key'>): 'github' | 'redmine' | 'jira' | 'none' {
  if (/^GH-\d+$/.test(issue.key)) return 'github'
  if (/^RM-\d+$/.test(issue.key)) return 'redmine'
  return /^[A-Z][A-Z0-9]*-\d+$/.test(issue.key) ? 'jira' : 'none'
}
