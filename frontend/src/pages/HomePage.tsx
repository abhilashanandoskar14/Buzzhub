import {
  ArrowRight,
  AlertTriangle,
  BarChart3,
  Check,
  ClipboardCheck,
  FileSpreadsheet,
  FolderKanban,
  Gauge,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Target,
  Upload,
  UsersRound,
} from 'lucide-react'
import { useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { loadDemoWorkspace } from '../services/demoDataService'

const demoTeamSummaries = loadDemoWorkspace().teamSummaries

const kpis = [
  {
    label: 'Demo Accuracy',
    value: '92.4%',
    change: '+2.1%',
    supportingText: 'placeholder methodology',
    tone: 'green',
    icon: Target,
  },
  {
    label: 'Active Projects',
    value: '18',
    change: '+3',
    supportingText: 'during this month',
    tone: 'blue',
    icon: FolderKanban,
  },
  {
    label: 'Pending Reviews',
    value: '7',
    change: '2 high priority',
    supportingText: 'require attention',
    tone: 'red',
    icon: ClipboardCheck,
  },
  {
    label: 'Demo Confidence',
    value: '86%',
    change: '+4%',
    supportingText: 'placeholder thresholds',
    tone: 'purple',
    icon: Gauge,
  },
]

const quickActions = [
  {
    title: 'New Analysis',
    description: 'Start a research analysis',
    to: '/new-analysis',
    icon: PlusCircle,
    tone: 'yellow',
  },
  {
    title: 'Upload Data',
    description: 'Add source files',
    to: '/new-analysis',
    icon: Upload,
    tone: 'blue',
  },
  {
    title: 'View Projects',
    description: 'Open previous work',
    to: '/projects',
    icon: FileSpreadsheet,
    tone: 'green',
  },
  {
    title: 'Convert AI Output',
    description: 'Transform uploaded results',
    to: '/ai-output-converter',
    icon: Sparkles,
    tone: 'purple',
  },
]

const projects = [
  {
    name: 'Consumer Sentiment Study',
    file: 'research_output_q3.xlsx',
    updated: '26 Sep 2026',
    status: 'Completed',
    confidence: '94%',
  },
  {
    name: 'Brand Tracking Q3',
    file: 'brand_tracking_q3.csv',
    updated: '25 Sep 2026',
    status: 'In Review',
    confidence: '88%',
  },
  {
    name: 'Market Sizing Analysis',
    file: 'market_analysis.xlsx',
    updated: '24 Sep 2026',
    status: 'Completed',
    confidence: '91%',
  },
  {
    name: 'Competitor Benchmarking',
    file: 'competitor_data.csv',
    updated: '22 Sep 2026',
    status: 'Pending Review',
    confidence: '76%',
  },
]

function getGreeting() {
  const currentHour = new Date().getHours()

  if (currentHour < 12) {
    return 'Good morning'
  }

  if (currentHour < 17) {
    return 'Good afternoon'
  }

  return 'Good evening'
}

function HomePage() {
  const navigate = useNavigate()
  const { user, isAdministrator } = useAuth()

  const fullName =
    user?.fullName?.trim() ||
    user?.email ||
    'BuzzHub user'

  const firstName =
    fullName.split(/\s+/).filter(Boolean)[0] ||
    'User'

  const roleLabel = isAdministrator
    ? 'Administrator'
    : 'Assistant Manager'

  return (
    <div className="home-page">
      <section className="welcome-section">
        <div>
          <div className="eyebrow-row">
            <span className="eyebrow">
              Research workspace
            </span>

            <span className="preview-badge">
              Demonstration data
            </span>
          </div>

          <h1>
            {getGreeting()}, {firstName}
          </h1>

          <p>
            Here is what is happening across your
            research operations.
          </p>
        </div>

        <div className="administrator-badge">
          <ShieldCheck size={18} />
          {roleLabel}
        </div>
      </section>

      <section
        className="kpi-grid"
        aria-label="Key performance indicators"
      >
        {kpis.map((kpi) => {
          const Icon = kpi.icon

          return (
            <article
              className="kpi-card"
              key={kpi.label}
            >
              <div
                className={`kpi-icon tone-${kpi.tone}`}
              >
                <Icon size={23} />
              </div>

              <div className="kpi-heading">
                <span>{kpi.label}</span>
                <strong>{kpi.value}</strong>
              </div>

              <div className="kpi-change">
                <span
                  className={`tone-text-${kpi.tone}`}
                >
                  {kpi.change}
                </span>

                <small>
                  {kpi.supportingText}
                </small>
              </div>
            </article>
          )
        })}
      </section>

      <section className="dashboard-grid">
        <article className="dashboard-card quick-actions-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">
                Start here
              </span>

              <h2>Quick Actions</h2>
            </div>

            <button
              type="button"
              className="text-button"
              onClick={() =>
                navigate('/new-analysis')
              }
            >
              View all
              <ArrowRight size={16} />
            </button>
          </div>

          <div className="quick-actions-grid">
            {quickActions.map((action) => {
              const Icon = action.icon

              return (
                <button
                  type="button"
                  className="quick-action"
                  key={action.title}
                  onClick={() =>
                    navigate(action.to)
                  }
                >
                  <span
                    className={`quick-icon tone-${action.tone}`}
                  >
                    <Icon size={21} />
                  </span>

                  <span>
                    <strong>{action.title}</strong>
                    <small>
                      {action.description}
                    </small>
                  </span>

                  <ArrowRight
                    size={17}
                    className="quick-arrow"
                  />
                </button>
              )
            })}
          </div>
        </article>

        <article className="dashboard-card workflow-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">
                Simple process
              </span>

              <h2>Analysis Workflow</h2>
            </div>
          </div>

          <div className="workflow">
            <div className="workflow-item is-current">
              <span>1</span>
              <strong>Upload</strong>
              <small>Add your source files</small>
            </div>

            <div className="workflow-connector" />

            <div className="workflow-item">
              <span>2</span>
              <strong>Validate</strong>
              <small>Check data quality</small>
            </div>

            <div className="workflow-connector" />

            <div className="workflow-item">
              <span>3</span>
              <strong>Review</strong>
              <small>Confirm the results</small>
            </div>
          </div>
        </article>

        <article className="dashboard-card chart-card">
          <div className="card-heading">
            <div>
              <span className="section-kicker">
                Last 12 weeks
              </span>

              <h2>Demo Accuracy Trend</h2>
            </div>

            <span className="chart-result">
              92.4%
            </span>
          </div>

          <div className="chart-wrapper">
            <div className="chart-axis">
              <span>100%</span>
              <span>80%</span>
              <span>60%</span>
            </div>

            <svg
              className="accuracy-chart"
              viewBox="0 0 500 180"
              role="img"
              aria-label="Synthetic demonstration accuracy trend"
            >
              <defs>
                <linearGradient
                  id="accuracyFill"
                  x1="0"
                  x2="0"
                  y1="0"
                  y2="1"
                >
                  <stop
                    offset="0%"
                    stopColor="#F5C400"
                    stopOpacity="0.35"
                  />

                  <stop
                    offset="100%"
                    stopColor="#F5C400"
                    stopOpacity="0"
                  />
                </linearGradient>
              </defs>

              <path
                className="chart-grid-line"
                d="M0 30 H500 M0 90 H500 M0 150 H500"
              />

              <path
                className="chart-area"
                d="M0 145 L45 132 L90 125 L135 112 L180 106 L225 91 L270 94 L315 78 L360 84 L405 62 L450 48 L500 38 L500 180 L0 180 Z"
              />

              <polyline
                className="chart-line"
                points="0,145 45,132 90,125 135,112 180,106 225,91 270,94 315,78 360,84 405,62 450,48 500,38"
              />

              <circle
                className="chart-endpoint"
                cx="500"
                cy="38"
                r="7"
              />
            </svg>
          </div>

          <div className="chart-labels">
            <span>Jul</span>
            <span>Aug</span>
            <span>Sep</span>
          </div>
        </article>
      </section>

      <section className="dashboard-card recent-projects-card">
        <div className="card-heading">
          <div>
            <span className="section-kicker">
              Continue working
            </span>

            <h2>Recent Projects</h2>
          </div>

          <button
            type="button"
            className="text-button"
            onClick={() =>
              navigate('/projects')
            }
          >
            View all projects
            <ArrowRight size={16} />
          </button>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Project</th>
                <th>Source file</th>
                <th>Last updated</th>
                <th>Status</th>
                <th>Confidence</th>
              </tr>
            </thead>

            <tbody>
              {projects.map((project) => (
                <tr key={project.name}>
                  <td>
                    <span className="project-name">
                      <BarChart3 size={17} />
                      <strong>
                        {project.name}
                      </strong>
                    </span>
                  </td>

                  <td>{project.file}</td>
                  <td>{project.updated}</td>

                  <td>
                    <span
                      className={`status-chip status-${project.status
                        .toLowerCase()
                        .replaceAll(' ', '-')}`}
                    >
                      {project.status ===
                        'Completed' && (
                        <Check size={14} />
                      )}

                      {project.status}
                    </span>
                  </td>

                  <td>
                    <span className="confidence-value">
                      <strong>
                        {project.confidence}
                      </strong>

                      <span>
                        <i
                          style={{
                            width:
                              project.confidence,
                          }}
                        />
                      </span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="home-operations-grid">
        <article className="dashboard-card">
          <div className="card-heading"><div><span className="section-kicker">Synthetic team view</span><h2>Team activity</h2></div><UsersRound size={21} /></div>
          <div className="team-activity-list">
            {demoTeamSummaries.map((team) => <div key={team.team}><strong>{team.team}</strong><span>{team.activeProjects} active</span><span>{team.completedThisMonth} completed</span></div>)}
          </div>
        </article>
        <article className="dashboard-card attention-card">
          <div className="card-heading"><div><span className="section-kicker">Demonstration alerts</span><h2>Work requiring attention</h2></div><AlertTriangle size={21} /></div>
          <button type="button" onClick={() => navigate('/projects')}><span className="attention-icon">2</span><span><strong>Projects need review</strong><small>Synthetic validation issues are waiting.</small></span><ArrowRight size={17} /></button>
          <button type="button" onClick={() => navigate('/confidence-review')}><span className="attention-icon">4</span><span><strong>Confidence records queued</strong><small>Demo Low and Blocked items are ready.</small></span><ArrowRight size={17} /></button>
          <button type="button" onClick={() => navigate('/new-analysis')}><span className="attention-icon">1</span><span><strong>Draft analysis incomplete</strong><small>Continue the local guided workflow.</small></span><ArrowRight size={17} /></button>
        </article>
      </section>
    </div>
  )
}

export default HomePage
