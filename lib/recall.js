import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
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
