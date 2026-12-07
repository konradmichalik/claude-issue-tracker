// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { Board } from './board'

export type BoardAction =
  | { kind: 'open-workspace'; workspaceId: string }
  | { kind: 'open-document'; workspaceId: string; path: string }
  | { kind: 'jump-to-agent'; workspaceId: string }
  | { kind: 'resume-session'; workspaceId: string; sessionId: string }
  | { kind: 'focus-terminal'; terminalId: string }

/** An agent in an Orca terminal that runs a known session. */
export interface SessionAgent {
  workspaceId: string
  terminalId: string
  state: 'working' | 'blocked' | 'waiting' | 'done'
  /** null when Orca has not reported the agent's session. */
  sessionId: string | null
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
  }
  interface PluginPanelEvents {
    /** Posted when an agent changes state, so open panels reload. */
    'board.changed': Record<string, never>
    /** Posted when another workspace gets the focus, so the project filter follows it. */
    'board.focus': { projectId: string | null }
  }
}
