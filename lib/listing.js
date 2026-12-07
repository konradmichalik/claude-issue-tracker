import { execFileSync } from 'node:child_process'
import { getSection, parseFrontmatter, parseRequirements } from './doc.js'

const topLevelEntries = section => (section || '').split('\n').filter(line => /^- /.test(line))

// Breadcrumbs ("- <date> HH:MM 🔖 …") share the section but are not findings.
function lastFinding(section) {
  const entries = topLevelEntries(section).filter(line => !line.includes('🔖'))
  return entries.length ? entries.at(-1).slice(2).trim() : null
}

// The newest "Nächster Schritt" wins, the line /i:note writes into each breadcrumb.
function nextStep(section) {
  const steps = (section || '').split('\n').map(line => line.match(/^\s*- Nächster Schritt:\s*(.+)$/)).filter(Boolean)
  return steps.length ? steps.at(-1)[1].trim() : null
}

function parseSession(entry) {
  const [date, id, branch] = String(entry).split(' ')
  return { date: date || '', id: id || '', branch: branch || '' }
}

// Only date and text of the newest comment: the panel has no use for who wrote it.
function newestComment(cache) {
  const comments = cache?.comments || []
  if (!comments.length) return null
  const newest = comments.reduce((a, b) => ((b.created || '') > (a.created || '') ? b : a))
  return { date: (newest.created || '').slice(0, 10), text: newest.body || '' }
}

// Hand-written frontmatter often quotes the title YAML-style; the regex parser keeps the quotes.
export function unquote(value) {
  const text = String(value || '')
  if (/^".*"$/.test(text)) return text.slice(1, -1).replace(/\\"/g, '"')
  if (/^'.*'$/.test(text)) return text.slice(1, -1).replace(/''/g, "'")
  return text
}

// Hand-written and pre-frontmatter documents carry "# KEY — Title" and a "**Status:** x" line,
// in list and backtick variants.
const headingTitle = content => (content.match(/^# (.+)$/m)?.[1].trim() || '').replace(/^\S+(\s+[—–-]|:)\s+/, '')
const statusLine = content => content.match(/^(?:- )?\*\*Status(?::\*\*|\*\*:)\s*`?([^`\n]+)`?/m)?.[1].trim() || ''

export function issueRow({ file, content, cache = null, merged = new Set(), modified = '' }) {
  const fm = parseFrontmatter(content)
  const requirements = parseRequirements(content).map(({ text, checked }) => ({ text, checked }))
  const findings = getSection(content, 'Erkenntnisse')
  const key = fm.key || file.replace(/\.md$/, '')
  return {
    file,
    key,
    title: unquote(fm.title) || headingTitle(content) || key,
    status: fm.status || statusLine(content),
    tracker: fm.tracker || 'none',
    url: fm.url || null,
    branch: fm.branch || null,
    updated: String(fm.updated || modified).slice(0, 10),
    progress: { checked: requirements.filter(r => r.checked).length, total: requirements.length },
    requirements,
    nextStep: nextStep(findings),
    finding: lastFinding(findings),
    sessions: [].concat(fm.sessions || []).map(parseSession),
    trackerStatus: cache?.state || null,
    parent: cache?.parent || null,
    comment: newestComment(cache),
    merged: !!fm.branch && merged.has(fm.branch)
  }
}

// Branches merged into origin/HEAD, or into main without a remote HEAD. No fetch: the panel shows
// what the last pull knew. A deleted branch is not listed, so it never counts as merged. A tip on
// the base's first-parent line is a branch without own commits (or a fast-forward merge, which
// looks the same), so it does not count either.
export function mergedBranches(cwd) {
  const git = args => execFileSync('git', args, { cwd, encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim()
  let base
  try { base = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']) } catch { base = 'main' }
  try {
    const firstParent = new Set(git(['rev-list', '--first-parent', base]).split('\n'))
    const branches = git(['branch', '--merged', base, '--format=%(refname:short) %(objectname)']).split('\n').filter(Boolean).map(line => line.split(' '))
    const baseName = base.replace(/^origin\//, '')
    return new Set(branches.filter(([name, tip]) => name !== baseName && !firstParent.has(tip)).map(([name]) => name))
  } catch {
    return new Set()
  }
}
