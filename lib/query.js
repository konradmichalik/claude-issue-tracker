import { unquote } from './listing.js'

export const PAGE = 100

// Which trackers a project uses is read from its own documents: there is no project configuration.
// A Jira project appears once a document of it exists. GitHub counts only for the project's own
// repository (`ownRepo`, from origin), so a document about another package does not list its issues.
export function queryTargets(docs, ownRepo) {
  const own = String(ownRepo || '').toLowerCase()
  const jira = new Map()
  let github = false
  for (const doc of docs) {
    const tracker = unquote(doc.tracker)
    if (tracker === 'jira') {
      const project = unquote(doc.key).match(/^([A-Z][A-Z0-9]*)-\d+$/)?.[1]
      if (!project) continue
      const base = unquote(doc.url).match(/^(https:\/\/[^/\s]+)\/browse\//)?.[1] || null
      if (!jira.get(project)) jira.set(project, base)
    }
    if (tracker === 'github' && own) {
      github ||= unquote(doc.ref).match(/^([\w.-]+\/[\w.-]+)#\d+$/)?.[1].toLowerCase() === own
    }
  }
  return { jira: [...jira].map(([project, base]) => ({ project, base })), github }
}

// Only key, title, status and URL leave this function: no assignee, reporter or other person fields.
export const jiraTickets = (raw, base) => raw.map(issue => ({
  key: issue.key,
  title: issue.fields?.summary || '',
  status: issue.fields?.status?.name || '',
  url: base ? `${base}/browse/${issue.key}` : null
}))

export const githubTickets = raw => raw.map(issue => ({ key: `GH-${issue.number}`, title: issue.title || '', status: 'open', url: issue.url || null }))
