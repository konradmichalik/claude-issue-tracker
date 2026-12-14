// Invented data for the panel tests and `orca plugin check`. The real panel gets its rows from the
// worker, see src/worker.ts.
import type { Board, Issue, Row } from './board'

type SampleIssue = Omit<Partial<Issue>, 'sessions'> & Pick<Issue, 'key' | 'title' | 'project' | 'status' | 'updated'> & { sessions?: Row['sessions'] }

// Local calendar dates, like the `updated` field the documents carry.
function ago(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const sample: SampleIssue[] = [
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
  { key: 'DEMO-398', title: 'Sitemap ohne Archivseiten', project: 'kunde-website', status: 'in-progress', updated: ago(4), progress: { checked: 4, total: 4 }, url: 'https://example.atlassian.net/browse/DEMO-398', merged: true, branch: 'bugfix/DEMO-398-sitemap-archive',
    requirements: ['Archivseiten fehlen in der Sitemap', 'Kategorieseiten bleiben drin', 'Cache wird nach dem Deploy geleert', 'Test für die Ausschlussregel'].map(text => ({ text, checked: true })) },
  { key: 'refactoring-cache', title: 'Cache-Schicht vereinfachen', project: 'claude-issue-tracker', status: 'in-progress', tracker: 'none', updated: ago(6), progress: { checked: 0, total: 3 }, nextStep: 'Messung vor dem Umbau' },
  { key: 'DEMO-420', title: 'Import aus dem Altsystem', project: 'kunde-website', status: 'analysis', updated: ago(2), url: 'https://example.atlassian.net/browse/DEMO-420' },
  { key: 'DEMO-405', title: 'Cache-Tags für die News-Liste', project: 'kunde-website', status: 'in-review', updated: ago(0), progress: { checked: 4, total: 4 }, url: 'https://example.atlassian.net/browse/DEMO-405', parent: 'DEMO-380', live: 'unread', sessions: [{ date: ago(0), id: '5f20c8e3', branch: 'feature/DEMO-405-news-cache-tags' }] },
  { key: 'GH-91', title: 'README überarbeiten', project: 'typo3-ext-demo', status: 'in-review', trackerStatus: 'Im Review', updated: ago(5), progress: { checked: 2, total: 2 }, url: 'https://github.com/example/typo3-ext-demo/issues/91' },
  { key: 'DEMO-390', title: 'Footer-Links korrigieren', project: 'kunde-shop', status: 'done', updated: ago(3), progress: { checked: 2, total: 2 }, url: 'https://example.atlassian.net/browse/DEMO-390' },
  { key: 'DEMO-377', title: 'Alter Termin-Export', project: 'kunde-shop', status: 'in-umsetzung', updated: ago(40) },
  { key: 'DEMO-301', title: 'Suchindex neu aufbauen', project: 'kunde-website', status: 'in-progress', updated: ago(63) },
  { key: 'DEMO-288', title: 'Newsletter-Abmeldung', project: 'kunde-shop', status: 'in-progress', updated: ago(91) },
  { key: 'GH-54', title: 'CI auf neue Runner umstellen', project: 'typo3-ext-demo', status: 'analysis', updated: ago(120) },
  { key: 'DEMO-250', title: 'Bildformate für Teaser', project: 'kunde-website', status: 'done', updated: ago(30) }
]

const withDefaults = (issue: SampleIssue): Issue => ({
  tracker: issue.key.startsWith('GH-') ? 'github' : 'jira',
  url: null,
  branch: null,
  progress: { checked: 0, total: 0 },
  requirements: [],
  nextStep: null,
  finding: null,
  trackerStatus: null,
  parent: null,
  comment: null,
  merged: false,
  workspaceId: `ws-${issue.key}`,
  hasWorktree: !!issue.branch,
  documentWorkspaceId: `ws-main-${issue.project}`,
  documentPath: `.issues/${issue.key}.md`,
  projectId: `p-${issue.project}`,
  ...issue,
  sessions: (issue.sessions ?? []).map(s => ({ ...s, workspaceId: `ws-${issue.key}` }))
})

export const sampleBoard: Board = { issues: sample.map(withDefaults), unreadable: ['kunde-portal'] }
