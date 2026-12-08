import { Badge, Heading, List, ListItem, Stack, type Tone } from 'orca'
import type { Issue } from './board'
import { LIVE, ageText, issueId, selectIssue, statusLabel } from './model'

// Short enough to scan: the key you recognise a ticket by, then the agent state or else the age.
// Progress, parent and merge state are in the details; the long project name goes last, where a
// narrow sidebar cuts.
// A row under "Agent aktiv" has no status heading above it, so it names its status.
function description(issue: Issue, showProject: boolean): string {
  const state = issue.live ? `${LIVE[issue.live].text} · ${statusLabel(issue.status)}` : ageText(issue.updated)
  return [issue.key, state, showProject && issue.project].filter(Boolean).join(' · ')
}

export function StatusSection({ column, issues, showProject }: { column: { label: string; tone: Tone }; issues: Issue[]; showProject: boolean }) {
  if (issues.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={2}>{column.label} <Badge tone={column.tone}>{String(issues.length)}</Badge></Heading>
      <List label={column.label}>
        {issues.map(issue => (
          <ListItem
            key={issueId(issue)}
            // The status is in the heading or the text; an icon marks only a row with an agent state.
            {...(issue.live ? { icon: LIVE[issue.live].icon } : {})}
            title={issue.title}
            description={description(issue, showProject)}
            onPress={() => selectIssue(issue)}
          />
        ))}
      </List>
    </Stack>
  )
}
