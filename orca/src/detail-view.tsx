import { Badge, Button, Callout, Heading, KeyValue, List, ListItem, Row, Stack, Text, set } from 'orca'
import type { Issue } from './board'
import { LIVE, ageText, isWebUrl, openUrl, progressText, run, selectedKey, statusLabel } from './model'

function facts(issue: Issue) {
  return [
    { label: 'Schlüssel', value: issue.key, code: true },
    { label: 'Status', value: statusLabel(issue.status) },
    issue.trackerStatus && { label: 'Im Tracker', value: issue.trackerStatus },
    issue.branch && { label: 'Branch', value: issue.merged ? `${issue.branch} (gemergt)` : issue.branch, tone: issue.merged ? 'success' as const : undefined },
    issue.parent && { label: 'Teil von', value: issue.parent },
    { label: 'Geändert', value: ageText(issue.updated) }
  ].filter(item => !!item)
}

function Requirements({ issue }: { issue: Issue }) {
  if (!issue.requirements?.length) return null
  return (
    <Stack gap="xs">
      <Heading level={3}>Anforderungen <Badge>{progressText(issue.progress) ?? ''}</Badge></Heading>
      {/* Read-only: a requirement is checked off in the document, and only after verification.
          KeyValue wraps long text, where a list row would cut it off in the narrow sidebar. */}
      <KeyValue
        label="Anforderungen"
        items={issue.requirements.map(r => ({ label: r.checked ? 'erledigt' : 'offen', value: r.text, tone: r.checked ? 'success' as const : undefined }))}
      />
    </Stack>
  )
}

// The newest session is the one an agent still runs while it works or waits; `unread` means it is done.
function Sessions({ issue }: { issue: Issue }) {
  if (!issue.sessions?.length) return null
  const newestFirst = [...issue.sessions].reverse()
  return (
    <Stack gap="xs">
      <Heading level={3}>Sessions</Heading>
      <List label="Sessions">
        {newestFirst.map((s, index) => {
          const running = index === 0 && (issue.live === 'working' || issue.live === 'waiting')
          const target = running ? issue.workspaceId : s.workspaceId
          return (
            <ListItem
              key={`${index}-${s.id}`}
              icon={running ? 'agent' : 'play'}
              title={`${running ? 'läuft · ' : ''}${s.date} · ${s.id}`}
              description={`${!target ? 'Kein Orca-Workspace für diesen Branch' : running ? 'Zum Agenten springen' : 'Fortsetzen'} · Branch ${s.branch}`}
              disabled={!target}
              onPress={target ? run(running ? { kind: 'jump-to-agent', workspaceId: target } : { kind: 'resume-session', workspaceId: target, sessionId: s.id }) : undefined}
            />
          )
        })}
      </List>
    </Stack>
  )
}

function Note({ title, children }: { title: string; children: string }) {
  return (
    <Stack gap="xs">
      <Heading level={3}>{title}</Heading>
      <Text size="sm">{children}</Text>
    </Stack>
  )
}

export function DetailView({ issue }: { issue: Issue }) {
  return (
    <Stack gap="md">
      <Row>
        <Button variant="ghost" size="sm" onPress={() => set(selectedKey, null)}>Zurück zur Liste</Button>
      </Row>
      <Stack gap="xs">
        <Heading level={2}>{issue.title}</Heading>
        <Row justify="between" align="center" gap="sm" wrap>
          <Text size="xs" weight="medium">{issue.project}</Text>
          {issue.live && <Badge tone={LIVE[issue.live].tone}>{LIVE[issue.live].text}</Badge>}
        </Row>
      </Stack>
      {issue.live === 'waiting' && (
        <Callout tone="warning" icon="bell" title="Claude wartet auf deine Antwort">
          {issue.workspaceId && <Button size="sm" onPress={run({ kind: 'jump-to-agent', workspaceId: issue.workspaceId })}>Zum Agenten springen</Button>}
        </Callout>
      )}
      <Row gap="sm" wrap>
        {issue.workspaceId && (
          <Button variant="solid" size="sm" icon="folder" onPress={run({ kind: 'open-workspace', workspaceId: issue.workspaceId })}>Workspace öffnen</Button>
        )}
        {issue.documentWorkspaceId && (
          <Button variant="outline" size="sm" icon="file-text" onPress={run({ kind: 'open-document', workspaceId: issue.documentWorkspaceId, path: issue.documentPath })}>Dokument öffnen</Button>
        )}
        {isWebUrl(issue.url) && (
          <Button variant="outline" size="sm" icon="open-external" onPress={openUrl(issue.url)}>Im Browser öffnen</Button>
        )}
      </Row>
      <KeyValue label="Stand" items={facts(issue)} />
      {issue.nextStep && <Note title="Weiter">{issue.nextStep}</Note>}
      <Requirements issue={issue} />
      {issue.finding && <Note title="Letzte Erkenntnis">{issue.finding}</Note>}
      {issue.comment && <Note title={`Letzter Tracker-Kommentar, ${ageText(issue.comment.date)}`}>{issue.comment.text}</Note>}
      <Sessions issue={issue} />
    </Stack>
  )
}
