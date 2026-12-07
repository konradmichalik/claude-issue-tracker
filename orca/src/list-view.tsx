import { Badge, Heading, List, ListItem, Stack, set } from 'orca'
import type { Issue } from './board'
import { COLUMNS, LIVE, ageText, isLocal, issueId, progressText, selectedKey } from './model'

// State comes first because the row icon alone would carry it by shape only, age second because a
// narrow sidebar truncates the end of the line.
function description(issue: Issue, showProject: boolean): string {
  return [
    issue.live && LIVE[issue.live].text,
    ageText(issue.updated),
    showProject && issue.project,
    isLocal(issue) && 'lokal',
    issue.key,
    issue.parent && `Teil von ${issue.parent}`,
    progressText(issue.progress),
    issue.merged && 'Branch gemergt'
  ].filter(Boolean).join(' · ')
}

export function StatusSection({ column, issues, showProject }: { column: (typeof COLUMNS)[number]; issues: Issue[]; showProject: boolean }) {
  if (issues.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={3}>{column.label} <Badge tone={column.tone}>{String(issues.length)}</Badge></Heading>
      <List label={column.label}>
        {issues.map(issue => (
          <ListItem
            key={issueId(issue)}
            icon={issue.live ? LIVE[issue.live].icon : column.icon}
            title={issue.title}
            description={description(issue, showProject)}
            onPress={() => set(selectedKey, issueId(issue))}
          />
        ))}
      </List>
    </Stack>
  )
}
