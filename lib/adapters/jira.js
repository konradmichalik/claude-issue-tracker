import { execFileSync } from 'node:child_process'

function assertKey(key) {
  if (!/^[A-Z][A-Z0-9]*-\d+$/.test(key)) throw new Error(`Ungültiger Jira-Key: ${key}`)
}

export function fetchJira(key) {
  assertKey(key)
  const out = execFileSync('jira', ['issue', 'view', key, '--raw'], { encoding: 'utf-8', maxBuffer: 1024 * 1024 * 20 })
  return JSON.parse(out)
}

export function postJiraComment(key, bodyFilePath) {
  assertKey(key)
  execFileSync('jira', ['issue', 'comment', 'add', key, '-T', bodyFilePath, '--no-input'], { stdio: 'inherit' })
}

export function moveJiraStatus(key, state, comment) {
  assertKey(key)
  const args = ['issue', 'move', key, state]
  if (comment) args.push('--comment', comment)
  execFileSync('jira', args, { stdio: 'inherit' })
}

// The open tickets of one project's sprint: jira-cli scopes every JQL to a project, so one call each.
export function listJiraSprint(project, limit) {
  if (!/^[A-Z][A-Z0-9]*$/.test(project)) throw new Error(`Ungültiges Jira-Projekt: ${project}`)
  try {
    const out = execFileSync('jira', ['issue', 'list', '-p', project, '--jql', 'sprint in openSprints() AND statusCategory != Done', '--raw', '--paginate', `0:${limit}`],
      { encoding: 'utf-8', maxBuffer: 1024 * 1024 * 20, timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
    return JSON.parse(out || '[]')
  } catch (error) {
    // jira-cli exits 1 on an empty result, which for a sprint is an ordinary answer.
    if (/^.*No result found for given query/m.test(String(error.stderr))) return []
    throw error
  }
}

export function preflightJira() {
  try {
    execFileSync('jira', ['me'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
