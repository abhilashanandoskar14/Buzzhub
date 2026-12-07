import type {
  AnalyticsPoint,
  ConfidenceRecord,
  DemoProject,
  DemoUser,
  MasterRecord,
  TeamSummary,
} from '../models/demo'

export const demoProjects: DemoProject[] = [
  {
    id: 'demo-project-001', name: 'Consumer Lending Review', vertical: 'Finserv', team: 'Finserv',
    owner: 'Demo Analyst A', updatedAt: '28 Sep 2026', status: 'In Review', workflow: 'Recurring Project',
    files: 2, demoAccuracy: 92, demoConfidence: 86,
    runs: [
      { id: 'run-001-b', startedAt: '28 Sep, 10:15', completedAt: '28 Sep, 10:18', status: 'In Review', inputFiles: 2, outputLabel: 'Comparison preview v2' },
      { id: 'run-001-a', startedAt: '21 Sep, 09:40', completedAt: '21 Sep, 09:43', status: 'Completed', inputFiles: 2, outputLabel: 'Comparison preview v1' },
    ],
  },
  {
    id: 'demo-project-002', name: 'Education Provider Snapshot', vertical: 'Education', team: 'Education',
    owner: 'Demo Analyst B', updatedAt: '27 Sep 2026', status: 'Completed', workflow: 'New Project',
    files: 3, demoAccuracy: 88, demoConfidence: 91,
    runs: [{ id: 'run-002-a', startedAt: '27 Sep, 14:02', completedAt: '27 Sep, 14:08', status: 'Completed', inputFiles: 3, outputLabel: 'Validated preview' }],
  },
  {
    id: 'demo-project-003', name: 'Home Services Comparison', vertical: 'Home', team: 'Home',
    owner: 'Demo Analyst C', updatedAt: '26 Sep 2026', status: 'Needs Attention', workflow: 'Recurring Project',
    files: 2, demoAccuracy: null, demoConfidence: 62,
    runs: [{ id: 'run-003-a', startedAt: '26 Sep, 11:30', completedAt: null, status: 'Needs Attention', inputFiles: 2, outputLabel: null }],
  },
  {
    id: 'demo-project-004', name: 'SMB Software Landscape', vertical: 'Finserv', team: 'SMB',
    owner: 'Demo Analyst D', updatedAt: '24 Sep 2026', status: 'Processing', workflow: 'New Project',
    files: 4, demoAccuracy: null, demoConfidence: null,
    runs: [{ id: 'run-004-a', startedAt: '24 Sep, 16:10', completedAt: null, status: 'Processing', inputFiles: 4, outputLabel: null }],
  },
  {
    id: 'demo-project-005', name: 'Health Product Refresh', vertical: 'Education', team: 'Health',
    owner: 'Demo Analyst E', updatedAt: '22 Sep 2026', status: 'Draft', workflow: 'Recurring Project',
    files: 0, demoAccuracy: null, demoConfidence: null, runs: [],
  },
]

export const demoTeamSummaries: TeamSummary[] = [
  { team: 'Finserv', activeProjects: 5, completedThisMonth: 8, attentionItems: 1 },
  { team: 'SMB', activeProjects: 3, completedThisMonth: 4, attentionItems: 0 },
  { team: 'Education', activeProjects: 4, completedThisMonth: 6, attentionItems: 2 },
  { team: 'Home', activeProjects: 2, completedThisMonth: 5, attentionItems: 1 },
  { team: 'Health', activeProjects: 2, completedThisMonth: 3, attentionItems: 0 },
]

export const demoConfidenceRecords: ConfidenceRecord[] = [
  { id: 'confidence-001', project: 'Consumer Lending Review', field: 'Annual fee', extractedValue: 'No annual fee', sourceExcerpt: 'The product page states that no annual fee applies.', sourceLabel: 'Synthetic product page excerpt', demoScore: 94, level: 'High', decision: 'Pending' },
  { id: 'confidence-002', project: 'Education Provider Snapshot', field: 'Course duration', extractedValue: '18 months', sourceExcerpt: 'Duration appears in a structured program summary and a supporting paragraph.', sourceLabel: 'Synthetic provider page excerpt', demoScore: 79, level: 'Medium', decision: 'Pending' },
  { id: 'confidence-003', project: 'Home Services Comparison', field: 'Availability', extractedValue: 'Nationwide', sourceExcerpt: 'Two synthetic source passages disagree about regional coverage.', sourceLabel: 'Synthetic conflicting evidence', demoScore: 48, level: 'Low', decision: 'Pending' },
  { id: 'confidence-004', project: 'SMB Software Landscape', field: 'Starting price', extractedValue: 'Unavailable', sourceExcerpt: 'No suitable evidence was present in the demonstration source.', sourceLabel: 'Synthetic missing evidence', demoScore: null, level: 'Blocked', decision: 'Pending' },
]

export const demoMasterRecords: MasterRecord[] = [
  { id: 'master-001', category: 'Vertical', label: 'Finserv', code: 'FIN', status: 'Active', updatedAt: '20 Sep 2026' },
  { id: 'master-002', category: 'Vertical', label: 'Home', code: 'HOME', status: 'Active', updatedAt: '20 Sep 2026' },
  { id: 'master-003', category: 'Vertical', label: 'Legal', code: 'LEGAL', status: 'Inactive', updatedAt: '20 Sep 2026' },
  { id: 'master-004', category: 'Workflow', label: 'New Project', code: 'NEW', status: 'Active', updatedAt: '19 Sep 2026' },
  { id: 'master-005', category: 'Workflow', label: 'Recurring Project', code: 'REC', status: 'Active', updatedAt: '19 Sep 2026' },
  { id: 'master-006', category: 'Reference label', label: 'Archived example', code: 'ARCH', status: 'Inactive', updatedAt: '10 Sep 2026' },
]

export const demoUsers: DemoUser[] = [
  { id: 'demo-user-001', name: 'Demo Administrator', emailLabel: 'admin.demo@example.invalid', role: 'Administrator', team: 'Finserv', status: 'Active', lastActive: 'Today, 10:42' },
  { id: 'demo-user-002', name: 'Demo Manager A', emailLabel: 'manager.a@example.invalid', role: 'Assistant Manager', team: 'Education', status: 'Active', lastActive: 'Today, 09:15' },
  { id: 'demo-user-003', name: 'Demo Manager B', emailLabel: 'manager.b@example.invalid', role: 'Assistant Manager', team: 'Home', status: 'Invited', lastActive: 'Not signed in' },
  { id: 'demo-user-004', name: 'Demo Former User', emailLabel: 'inactive@example.invalid', role: 'Assistant Manager', team: 'SMB', status: 'Inactive', lastActive: '18 Sep 2026' },
]

export const demoAnalytics: AnalyticsPoint[] = [
  { label: 'W1', demoAccuracy: 78, volume: 920, productivity: 74 },
  { label: 'W2', demoAccuracy: 82, volume: 1140, productivity: 77 },
  { label: 'W3', demoAccuracy: 80, volume: 1080, productivity: 73 },
  { label: 'W4', demoAccuracy: 86, volume: 1320, productivity: 81 },
  { label: 'W5', demoAccuracy: 89, volume: 1470, productivity: 84 },
  { label: 'W6', demoAccuracy: 91, volume: 1530, productivity: 87 },
]
