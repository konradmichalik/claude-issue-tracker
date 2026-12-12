import { Button, Checkbox, Heading, Input, Row, Stack, Text, read, set } from 'orca'
import { cancelCreate, createAgent, createName, createPending, createSetup, createWorktree, creating } from './model'
import { WORKSPACE_NAME } from './protocol'

// The form replaces list or details, like the details replace the list: the sidebar has no room for
// a dialog. The agent starts on the ticket with the command shown, the document stays /i:new's job.
export function CreateView() {
  const target = read(creating)
  if (!target) return null
  const name = read(createName)
  const valid = WORKSPACE_NAME.test(name)
  const pending = read(createPending)
  const create = () => { if (valid) void createWorktree() }
  return (
    <Stack gap="md">
      <Stack gap="xs">
        <Heading level={2}>Neuer Worktree</Heading>
        <Text size="sm">{target.title}</Text>
        <Text size="xs" muted>{`${target.key} · ${target.context}`}</Text>
      </Stack>
      <Stack gap="xs">
        <Input label="Name" value={name} invalid={!valid} onChange={value => set(createName, value)} onSubmit={create} />
        {!valid && <Text size="xs" tone="danger">Nur Buchstaben, Ziffern, Punkt, Bindestrich, Unterstrich und Schrägstrich, beginnend mit Buchstabe oder Ziffer</Text>}
      </Stack>
      <Checkbox
        label="Claude Code starten"
        description={`/i:${target.hasDocument ? 'update' : 'new'} ${target.key}`}
        checked={read(createAgent)}
        onChange={on => set(createAgent, on)}
      />
      <Checkbox
        label="Setup ausführen"
        description="Die Worktree-Hooks des Projekts, etwa ein eigenes DDEV-Projekt"
        checked={read(createSetup)}
        onChange={on => set(createSetup, on)}
      />
      <Row gap="sm">
        <Button variant="solid" size="sm" icon="add" disabled={!valid || pending} onPress={create}>{pending ? 'Wird angelegt' : 'Worktree anlegen'}</Button>
        <Button variant="ghost" size="sm" onPress={cancelCreate}>Abbrechen</Button>
      </Row>
    </Stack>
  )
}
