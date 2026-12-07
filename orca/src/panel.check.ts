// `orca plugin check` renders the panel once per scenario: the sample board, and the real worker
// on a host without projects.
import { defineCheck } from 'orca/testing'
import { sampleBoard } from './sample'

export default defineCheck({
  sample: { requests: { 'board.load': sampleBoard } },
  empty: {
    results: {
      'project.list': { projects: [], truncated: false },
      'workspace.list': { workspaces: [], truncated: false }
    }
  }
})
