import { Button, Callout, Collapsible, Field, Input, Stack, Switch, read, set } from 'orca'
import { jqlQuery, lastAction, mineOnly, sprintOnly } from './model'
import type { JiraResult } from './sample'

export function JiraFilterControls({ hidden, error }: { hidden: number; error?: string }) {
  const sprint = read(sprintOnly)
  const mine = read(mineOnly)
  const jql = read(jqlQuery)
  const active = [sprint && 'Sprint', mine && 'mir zugewiesen', jql && `JQL „${jql}“`].filter(Boolean)
  return (
    // The title names every active filter, so folding the section never hides that the list is narrowed.
    <Collapsible
      title={active.length ? `Jira-Filter${error ? ' (nicht aktiv)' : ''}: ${active.join(', ')}` : 'Jira-Filter'}
      description={hidden > 0 ? `${hidden} Tickets außerhalb von Jira ausgeblendet` : undefined}
    >
      <Stack gap="sm">
        <Switch label="Aktueller Sprint" checked={sprint} onChange={checked => set(sprintOnly, checked)} />
        <Switch label="Mir zugewiesen" checked={mine} onChange={checked => set(mineOnly, checked)} />
        <Field label="JQL" description="Wird mit Enter an Jira geschickt" error={error}>
          <Input
            label="JQL"
            labelHidden
            invalid={!!error}
            defaultValue={jql}
            placeholder="z. B. labels = frontend"
            onSubmit={value => set(jqlQuery, value.trim())}
          />
        </Field>
      </Stack>
    </Collapsible>
  )
}

export function JiraError({ result }: { result: JiraResult }) {
  return result && 'error' in result ? <Callout tone="danger" icon="error" title={result.error} /> : null
}

// Sits below the list: it points away from the board, so it must not push the tickets down.
export function MissingDocuments({ count }: { count: number }) {
  if (count === 0) return null
  return (
    <Callout tone="neutral" icon="info" title={`${count} ${count === 1 ? 'Ticket' : 'Tickets'} im Filter ohne Dokument`}>
      <Button size="sm" variant="outline" onPress={() => set(lastAction, 'die Orca-Aufgaben mit diesem Filter öffnen')}>In Orca-Aufgaben öffnen</Button>
    </Callout>
  )
}
