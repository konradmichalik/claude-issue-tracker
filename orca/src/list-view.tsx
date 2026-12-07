import { Badge, Heading, List, ListItem, Stack, set } from 'orca'
import { LIVE, ageText, progressText, selectedKey } from './model'
import type { Issue } from './sample'

// State comes first because the row icon alone would carry it by shape only, age second because a
// narrow sidebar truncates the end of the line.
function description(issue: Issue, showProject: boolean): string {
  return [
    issue.live && LIVE[issue.live].text,
    ageText(issue.updated),
    showProject && issue.project,
    issue.key,
    issue.parent && `Teil von ${issue.parent}`,
    progressText(issue.progress),
    issue.merged && 'Branch gemergt'
  ].filter(Boolean).join(' · ')
}

export function StatusSection({ label, issues, showProject }: { label: string; issues: Issue[]; showProject: boolean }) {
  if (issues.length === 0) return null
  return (
    <Stack gap="xs">
      <Heading level={3}>{label} <Badge>{String(issues.length)}</Badge></Heading>
      <List label={label}>
        {issues.map(issue => (
          <ListItem
            key={issue.key}
            icon={issue.live ? LIVE[issue.live].icon : 'file-text'}
            title={issue.title}
            description={description(issue, showProject)}
            onPress={() => set(selectedKey, issue.key)}
          />
        ))}
      </List>
    </Stack>
  )
}
