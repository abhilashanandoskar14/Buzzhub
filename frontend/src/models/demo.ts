export type ProjectStatus =
  | 'Draft'
  | 'Processing'
  | 'In Review'
  | 'Completed'
  | 'Needs Attention'

export type WorkflowType =
  | 'New Project'
  | 'Recurring Project'

export type DemoRun = {
  id: string
  startedAt: string
  completedAt: string | null
  status: ProjectStatus
  inputFiles: number
  outputLabel: string | null
}

export type DemoProject = {
  id: string
  name: string
  vertical: string
  team: string
  owner: string
  updatedAt: string
  status: ProjectStatus
  workflow: WorkflowType
  files: number
  demoAccuracy: number | null
  demoConfidence: number | null
  runs: DemoRun[]
}

export type ConfidenceLevel = 'High' | 'Medium' | 'Low' | 'Blocked'
export type ReviewDecision = 'Pending' | 'Approved' | 'Corrected' | 'Rejected'

export type ConfidenceRecord = {
  id: string
  project: string
  field: string
  extractedValue: string
  sourceExcerpt: string
  sourceLabel: string
  demoScore: number | null
  level: ConfidenceLevel
  decision: ReviewDecision
}

export type MasterRecord = {
  id: string
  category: 'Vertical' | 'Workflow' | 'Reference label'
  label: string
  code: string
  status: 'Active' | 'Inactive'
  updatedAt: string
}

export type DemoUser = {
  id: string
  name: string
  emailLabel: string
  role: 'Administrator' | 'Assistant Manager'
  team: string
  status: 'Active' | 'Inactive' | 'Invited'
  lastActive: string
}

export type TeamSummary = {
  team: string
  activeProjects: number
  completedThisMonth: number
  attentionItems: number
}

export type AnalyticsPoint = {
  label: string
  demoAccuracy: number
  volume: number
  productivity: number
}

export type LocalFileMetadata = {
  id: string
  name: string
  size: number
  extension: string
  mediaType: string
  purpose: 'Primary' | 'QA' | 'AI output'
}
