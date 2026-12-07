import { BookOpen, CheckCircle2, CircleHelp, FileQuestion, ShieldCheck } from 'lucide-react'
import { DemoNotice, PageHeader } from '../components/WorkspaceUI'

const guides = [
  { title: 'Run an Accuracy Score analysis', body: 'Enter project details, choose Primary and QA `.xlsx` or `.csv` Matrix files, review structural validation, then calculate. Files and results remain in browser memory and are never uploaded. The headline score is correct eligible atomic points divided by all eligible atomic points.' },
  { title: 'Explore and export Accuracy', body: 'Use company, product, metric, scope, result, reason and score-band filters. Filters update the diagnostic charts and comparison detail while the complete-run headline remains fixed. Excel export can omit Comparison Detail when source values are sensitive.' },
  { title: 'Find project history', body: 'Use project filters, select a project and review its synthetic processing runs. Demonstration outputs cannot be downloaded.' },
  { title: 'Calculate and review Confidence', body: 'Open Confidence Review, select an Evidence workbook, confirm its mapping, resolve conflicting duplicates, then calculate Confidence Score 1.0.0. Reviewers must choose a controlled reason when approving, correcting or rejecting a datapoint. The score measures evidence support; it is not a probability that the value is correct.' },
  { title: 'Convert AI output', body: 'Choose a local `.xlsx` file, confirm the Evidence sheet and column mappings, review safe validation counts, resolve every duplicate group, preview the dynamic Metric columns and download the converted Excel file. The workbook stays in browser memory and is cleared on refresh, sign-out or reset.' },
  { title: 'Manage authenticator MFA', body: 'Open Settings to check MFA status or enroll an authenticator. Lost-device recovery and device replacement require Administrator assistance.' },
]

export default function HelpPage() {
  return (
    <div className="workspace-page">
      <PageHeader eyebrow="Plain-language support" title="Help and Guides"
        description="Learn the current BuzzHub workflows and see which methodologies still require business approval." />
      <DemoNotice>Examples describe the synthetic working structure and do not contain internal research data.</DemoNotice>

      <section className="help-grid">
        <article className="workspace-card help-intro"><BookOpen size={28} /><h2>First-release workflow guide</h2><p>BuzzHub separates secure identity checks from demonstration business workflows. Look for the yellow Demonstration data notice before interpreting any value.</p></article>
        <article className="workspace-card help-intro"><ShieldCheck size={28} /><h2>Security and access</h2><p>Your role and team come from the protected `/app/me` service. Administrator navigation is never granted from browser-cached profile data.</p></article>
        <article className="workspace-card help-intro"><CircleHelp size={28} /><h2>Need assistance?</h2><p>Contact an Administrator for account access, MFA recovery or device replacement. Never share passwords, codes, setup keys or tokens.</p></article>
      </section>

      <section className="workspace-card guide-list"><header className="card-heading"><div><span className="section-kicker">Step-by-step guides</span><h2>Major workflows</h2></div></header>
        {guides.map((guide, index) => <details key={guide.title} open={index === 0}><summary>{guide.title}</summary><p>{guide.body}</p></details>)}
      </section>

      <section className="methodology-grid">
        <article className="workspace-card unresolved-card"><CheckCircle2 size={24} /><span className="section-kicker">Approved specification 1.0.0</span><h2>Accuracy calculation</h2><p>Accuracy scores Company ID + Product ID + product metrics, and Company ID + company metrics once per company. QA blanks are unscorable, Primary blanks are defects, structural product omissions are defects and duplicate product keys are excluded for review. Percentages display to five decimal places.</p><a href="/docs-placeholder" onClick={(event) => event.preventDefault()} aria-disabled="true">The complete specification is maintained in project documentation</a></article>
        <article className="workspace-card unresolved-card"><FileQuestion size={24} /><span className="section-kicker">Approved specification 1.0.0</span><h2>Confidence scoring</h2><p>Confidence combines Source evidence (30), usable Value (20), Reasoning availability (20), the AI label (15), a valid Captured timestamp (10) and duplicate consistency (5). Hard blocks aggregate as zero. Supported NOT_APPLICABLE values score 100. Future QA calibration is still required.</p><a href="/docs-placeholder" onClick={(event) => event.preventDefault()} aria-disabled="true">The complete methodology is maintained in project documentation</a></article>
      </section>
    </div>
  )
}
