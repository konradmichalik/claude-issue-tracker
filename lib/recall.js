import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const projectsRoot = () => join(homedir(), '.claude', 'projects')

function extractText(content) {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map(b => (b.type === 'text' ? b.text : '')).join(' ')
  return ''
}

// Transcripts run to several MB, so lines are filtered as text before parsing
// and the scan stops at the first entry that matches.
function findEntry(file, lineFilter, match) {
  let lines
  try { lines = readFileSync(file, 'utf-8').split('\n') } catch { return null }
  for (const line of lines) {
    if (!lineFilter(line)) continue
    let entry
    try { entry = JSON.parse(line) } catch { continue }
    if (match(entry)) return entry
  }
  return null
}

// Subagent transcripts under <session>/subagents/ carry their parent's
// sessionId, so one session can match in several files. Hits are counted per
// session, not per file.
export function recall(key, { limit = 20 } = {}) {
  let files
  try {
    files = execFileSync('grep', ['-rlF', '--include=*.jsonl', key, projectsRoot()], { encoding: 'utf-8', maxBuffer: 1024 * 1024 * 20 })
      .split('\n').filter(Boolean)
  } catch {
    return []
  }

  const bySession = new Map()
  for (const file of files) {
    const entry = findEntry(file, line => line.includes(key), e => extractText(e.message?.content).includes(key))
    if (!entry) continue
    const sessionId = entry.sessionId || file
    const known = bySession.get(sessionId)
    if (known && (known.timestamp || '') <= (entry.timestamp || '')) continue
    if (!known && bySession.size >= limit) continue
    const text = extractText(entry.message.content)
    const idx = text.indexOf(key)
    bySession.set(sessionId, {
      timestamp: entry.timestamp,
      sessionId: (entry.sessionId || '').slice(0, 8),
      project: (entry.cwd || '').split('/').pop(),
      snippet: text.slice(Math.max(0, idx - 40), idx + 80).replace(/\s+/g, ' ').trim()
    })
  }
  return [...bySession.values()].sort((a, b) => (a.timestamp || '').localeCompare(b.timestamp || ''))
}

// `claude --resume` only finds a session from the folder it was started in,
// which for worktrees is not the main checkout. Older entries record only the
// first 8 characters of the ID, so a prefix that matches more than one
// transcript counts as unknown.
export function findSessionStart(idPrefix) {
  if (!/^[0-9a-f-]{8,}$/.test(idPrefix)) return null
  let projects
  try { projects = readdirSync(projectsRoot()) } catch { return null }
  const matches = projects.flatMap(project => {
    let files
    try { files = readdirSync(join(projectsRoot(), project)) } catch { return [] }
    return files.filter(f => f.startsWith(idPrefix) && f.endsWith('.jsonl')).map(f => join(projectsRoot(), project, f))
  })
  if (matches.length !== 1) return null
  const cwd = findEntry(matches[0], line => line.includes('"cwd"'), e => e.cwd)?.cwd
  if (!cwd) return null
  return { sessionId: matches[0].split('/').pop().slice(0, -'.jsonl'.length), cwd }
}
