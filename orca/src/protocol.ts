// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { Board } from './board'

export type BoardAction =
  | { kind: 'open-workspace'; workspaceId: string }
  | { kind: 'open-document'; workspaceId: string; path: string }
  | { kind: 'jump-to-agent'; workspaceId: string }
  | { kind: 'resume-session'; workspaceId: string; sessionId: string }
  | { kind: 'focus-terminal'; terminalId: string }
  /** A new worktree for a ticket; startAgent runs /i:new, or /i:update when the ticket has a document. */
  | { kind: 'create-workspace'; projectId: string; key: string; name: string; startAgent: boolean; runSetup: boolean; hasDocument: boolean }

/** An agent in an Orca terminal that runs a known session. */
export interface SessionAgent {
  workspaceId: string
  terminalId: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  /** null when Orca has not reported the agent's session. */
  sessionId: string | null
}

/** An open ticket from `bin/i query`: the sprint in Jira, open issues of the own repo in GitHub. */
export interface TrackerTicket { key: string; title: string; status: string; url: string | null }

export interface TrackerAnswer {
  tickets: TrackerTicket[]
  /** Project keys or repositories bin/i query could not ask. */
  failed: string[]
  truncated: boolean
  /** The project's main checkout, where a ticket without a document opens. */
  workspaceId: string | null
}

declare module 'orca' {
  interface PluginRequests {
    /** Every issue document of every local Orca project, with the agent state of its workspace. */
    'board.load': { output: Board }
    /** Runs one action of the detail view and answers what went wrong, if anything. */
    'board.act': { input: BoardAction; output: { ok: boolean; message?: string } }
    /** The agents that run a session in the given workspaces, for the session rows of the details. */
    'board.sessions': { input: { workspaceIds: string[] }; output: { agents: SessionAgent[] } }
    /** The project of the workspace focused last, for a panel that opens after the change. */
    'board.focused': { output: { projectId: string | null } }
    /** The open tracker tickets of one project; one network call per tracker project, so asked on demand. */
    'board.tracker': { input: { projectId: string }; output: TrackerAnswer }
  }
  interface PluginPanelEvents {
    /** Posted when an agent changes state, so open panels reload. */
    'board.changed': Record<string, never>
    /** Posted when another workspace gets the focus, so the project filter follows it. */
    'board.focus': { projectId: string | null }
  }
}
