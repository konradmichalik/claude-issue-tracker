import { Badge, Heading, List, ListItem, Stack, Text, type IconName, type OrcaElement, type Tone } from 'orca'
import type { Issue } from './board'
import { LIVE, ageText, issueId, selectIssue, statusLabel } from './model'

// The one reason that put the row in its band. A row that has not started yet says its status and
// age instead. Progress, parent and merge state are in the details.
function reason(issue: Issue): string {
  const status = statusLabel(issue.status)
  if (issue.live === 'waiting') return 'Claude wartet'
  if (issue.live === 'unread') return `Antwort ungelesen · ${status}`
  if (issue.live === 'working') return `Agent arbeitet · ${status}`
  return issue.hasWorktree ? `${status}, kein Agent` : `${status} · ${ageText(issue.updated)}`
}

// An icon marks only a row with an agent state or a worktree, so a row not started yet stays quiet.
function iconOf(issue: Issue): IconName | undefined {
  if (issue.live) return LIVE[issue.live].icon
  return issue.hasWorktree ? 'branch' : undefined
}

// The key you recognise a ticket by goes first; the long project name goes last, where a narrow
// sidebar cuts.
// `extra` are rows that are not documents (tracker tickets); `footer` keeps the band drawn even when
// empty, for a control that must stay reachable.
export function BandSection({ label, tone, hint, issues, showProject, extra = [], footer }: {
  label: string
  tone: Tone
  hint?: string
  issues: Issue[]
  showProject: (issue: Issue) => boolean
  extra?: OrcaElement[]
  footer?: OrcaElement | null
}) {
  const count = issues.length + extra.length
  if (count === 0 && !footer) return null
  return (
    <Stack gap="xs">
      <Heading level={2}>{label} <Badge tone={tone}>{String(count)}</Badge></Heading>
      {hint && <Text size="xs" muted>{hint}</Text>}
      {count > 0 && <List label={label}>
        {issues.map(issue => (
          <ListItem
            key={issueId(issue)}
            {...(iconOf(issue) ? { icon: iconOf(issue) } : {})}
            title={issue.title}
            description={[issue.key, reason(issue), showProject(issue) && issue.project].filter(Boolean).join(' · ')}
            onPress={() => selectIssue(issue)}
          />
        ))}
        {extra}
      </List>}
      {footer}
    </Stack>
  )
}
