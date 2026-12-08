import { Badge, Button, Callout, Collapsible, Heading, KeyValue, List, ListItem, Markdown, Row, Skeleton, Stack, Text, read, set, type IconName } from 'orca'
import type { Issue } from './board'
import { LIVE, ageText, isWebUrl, openUrl, progressText, run, selectedKey, sessionAgents, sessionState, statusLabel, trackerLabel, type SessionState } from './model'
import type { BoardAction } from './protocol'

// The source note ("(Quelle: Kommentar 27.11.)") matters in the document, not at a glance.
const withoutSource = (text: string) => text.replace(/\s*\(Quelle:[^)]*\)\s*$/, '')

function facts(issue: Issue) {
  const status = statusLabel(issue.status)
  return [
    { label: 'Status', value: status },
    issue.trackerStatus && issue.trackerStatus !== status && { label: 'Im Tracker', value: issue.trackerStatus },
    { label: 'Tracker', value: trackerLabel(issue.tracker) },
    issue.branch && { label: 'Branch', value: issue.merged ? `${issue.branch} (gemergt)` : issue.branch, tone: issue.merged ? 'success' as const : undefined },
    issue.parent && { label: 'Teil von', value: issue.parent },
    { label: 'Geändert', value: ageText(issue.updated) }
  ].filter(item => !!item)
}

// Read-only: a requirement is checked off in the document, and only after verification.
function Requirements({ issue }: { issue: Issue }) {
  if (!issue.requirements.length) return null
  const open = issue.requirements.filter(r => !r.checked)
  const done = issue.requirements.filter(r => r.checked)
  // Plain bullets: open and done are already separate, a checkbox per line would only repeat that.
  const bullets = (items: Issue['requirements']) => items.map(r => `- ${withoutSource(r.text)}`).join('\n')
  return (
    <Stack gap="xs">
      <Heading level={3}>Anforderungen <Badge tone={open.length === 0 ? 'success' : 'neutral'}>{progressText(issue.progress) ?? ''}</Badge></Heading>
      {open.length > 0 && <Markdown content={bullets(open)} />}
      {done.length > 0 && (
        <Collapsible title={`Erledigt (${done.length})`}>
          <Markdown content={bullets(done)} />
        </Collapsible>
      )}
    </Stack>
  )
}

const SESSION: Record<SessionState, { icon: IconName; state: string; action: string }> = {
  working: { icon: 'agent', state: 'Arbeitet', action: 'Zum Terminal' },
  waiting: { icon: 'bell', state: 'Wartet auf dich', action: 'Zum Terminal' },
  done: { icon: 'terminal', state: 'Fertig', action: 'Zum Terminal' },
  closed: { icon: 'play', state: 'Nicht offen', action: 'Fortsetzen' }
}

// Each session carries its own agent state: a running one focuses its terminal, a closed one resumes.
function Sessions({ issue }: { issue: Issue }) {
  if (!issue.sessions.length) return null
  const agents = read(sessionAgents)
  // `live` is known at once, the agents arrive a round trip later and defaultOpen is read only on mount.
  const running = issue.live === 'working' || issue.live === 'waiting'
  // Until the agents answer, a row would offer to resume a session that may still run.
  if (!agents) {
    return (
      <Collapsible title={`Sessions (${issue.sessions.length})`} defaultOpen={running}>
        <Skeleton shape="text" lines={issue.sessions.length} label="Sessions werden geladen" />
      </Collapsible>
    )
  }
  const rows = [...issue.sessions].reverse().map(s => ({ session: s, ...sessionState(s, agents) }))
  return (
    <Collapsible title={`Sessions (${issue.sessions.length})`} defaultOpen={running}>
      <List label="Sessions">
        {rows.map(({ session: s, state, terminalId }, index) => {
          // An agent Orca reports without a session id, where this session resumes or in the issue's
          // workspace, may be this one: never resume it a second time.
          const anonymous = index === 0 && state === 'closed'
            ? agents.find(a => !!a.workspaceId && (a.workspaceId === s.workspaceId || a.workspaceId === issue.workspaceId) && !a.sessionId && a.state !== 'done')
            : undefined
          const unmatched = !!anonymous
          const action: BoardAction | null = terminalId
            ? { kind: 'focus-terminal', terminalId }
            : anonymous ? { kind: 'jump-to-agent', workspaceId: anonymous.workspaceId }
              : s.workspaceId && !s.lost ? { kind: 'resume-session', workspaceId: s.workspaceId, sessionId: s.id } : null
          const label = unmatched ? 'Agent läuft' : s.lost && !terminalId ? 'Nicht auffindbar' : SESSION[state].state
          const hint = unmatched ? 'Zum Agenten' : action ? SESSION[state].action
            : s.lost ? 'Session nicht mehr auffindbar' : 'Kein Orca-Workspace für diesen Branch'
          return (
            <ListItem
              key={`${index}-${s.id}`}
              icon={unmatched ? 'agent' : s.lost && !terminalId ? 'warning' : SESSION[state].icon}
              title={`${label} · ${s.date} · ${s.id.slice(0, 8)}`}
              description={`${hint} · Branch ${s.branch}`}
              disabled={!action}
              onPress={action ? run(action) : undefined}
            />
          )
        })}
      </List>
    </Collapsible>
  )
}

// Collapsible titles truncate in the narrow sidebar, so a date goes into the body.
function Folded({ title, date, children }: { title: string; date?: string; children: string }) {
  return (
    <Collapsible title={title}>
      <Stack gap="xs">
        {date && <Text size="xs" muted>{date}</Text>}
        <Text size="sm">{children}</Text>
      </Stack>
    </Collapsible>
  )
}

function Actions({ issue }: { issue: Issue }) {
  return (
    <Row gap="sm" wrap>
      {issue.workspaceId && (
        <Button variant="solid" size="xs" icon="folder" tooltip="Workspace in Orca öffnen" onPress={run({ kind: 'open-workspace', workspaceId: issue.workspaceId })}>Workspace</Button>
      )}
      {issue.documentWorkspaceId && issue.documentPath && (
        <Button variant="outline" size="xs" icon="file-text" tooltip="Issue-Dokument im Editor öffnen" onPress={run({ kind: 'open-document', workspaceId: issue.documentWorkspaceId, path: issue.documentPath })}>Dokument</Button>
      )}
      {isWebUrl(issue.url) && (
        <Button variant="outline" size="xs" icon="open-external" tooltip="Ticket im Browser öffnen" onPress={openUrl(issue.url)}>Ticket</Button>
      )}
    </Row>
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
        <Row gap="sm" align="center" wrap>
          <Text size="xs" weight="medium">{`${issue.project} · ${issue.key}`}</Text>
          {issue.live && <Badge tone={LIVE[issue.live].tone}>{LIVE[issue.live].text}</Badge>}
        </Row>
      </Stack>
      {issue.live === 'waiting' && (
        <Callout tone="warning" icon="bell" title="Claude wartet auf deine Antwort">
          {issue.workspaceId && <Button size="sm" onPress={run({ kind: 'jump-to-agent', workspaceId: issue.workspaceId })}>Zum Agenten springen</Button>}
        </Callout>
      )}
      <Actions issue={issue} />
      {issue.nextStep && (
        <Callout tone="accent" icon="next" title="Weiter">
          <Text size="sm">{issue.nextStep}</Text>
        </Callout>
      )}
      <Requirements issue={issue} />
      <KeyValue label="Stand" items={facts(issue)} />
      <Stack gap="xs">
        {issue.finding && <Folded title="Letzte Erkenntnis">{issue.finding}</Folded>}
        {issue.comment && <Folded title="Tracker-Kommentar" date={ageText(issue.comment.date)}>{issue.comment.text}</Folded>}
        <Sessions issue={issue} />
      </Stack>
    </Stack>
  )
}
