import {
  demoAnalytics,
  demoConfidenceRecords,
  demoMasterRecords,
  demoProjects,
  demoTeamSummaries,
  demoUsers,
} from '../data/demoData'

export type DemoWorkspaceData = {
  projects: typeof demoProjects
  teamSummaries: typeof demoTeamSummaries
  confidenceRecords: typeof demoConfidenceRecords
  masterRecords: typeof demoMasterRecords
  users: typeof demoUsers
  analytics: typeof demoAnalytics
}

export interface WorkspaceDataService {
  load(): Promise<DemoWorkspaceData>
}

function copyFixtures(): DemoWorkspaceData {
  return structuredClone({
    projects: demoProjects,
    teamSummaries: demoTeamSummaries,
    confidenceRecords: demoConfidenceRecords,
    masterRecords: demoMasterRecords,
    users: demoUsers,
    analytics: demoAnalytics,
  })
}

export const demoDataService: WorkspaceDataService = {
  async load() {
    return copyFixtures()
  },
}

export function loadDemoWorkspace(): DemoWorkspaceData {
  return copyFixtures()
}
