import type { AccuracyEntitySummary, AccuracyReasonCount, AccuracySummary } from '../../engines/accuracy/index.ts'
import { formatAccuracy } from '../../engines/accuracy/index.ts'
import { buildAccuracyDistribution } from '../../engines/accuracy/chartModel.ts'

export function CorrectDefectDonut({ summary }: { summary: AccuracySummary }) {
  const correctAngle = summary.eligiblePoints ? (summary.correct / summary.eligiblePoints) * 360 : 0
  return (
    <div className="accuracy-donut-layout">
      <div className="accuracy-donut" role="img" aria-label={`${summary.correct} correct and ${summary.defects} defects`}
        style={{ background: `conic-gradient(var(--yellow) 0deg ${correctAngle}deg, var(--chart-defect) ${correctAngle}deg 360deg)` }}>
        <span><strong>{summary.eligiblePoints}</strong><small>eligible</small></span>
      </div>
      <dl className="chart-legend"><div><dt><i className="legend-correct" />Correct</dt><dd>{summary.correct}</dd></div>
        <div><dt><i className="legend-defect" />Defect</dt><dd>{summary.defects}</dd></div></dl>
    </div>
  )
}

export function RankedAccuracyBars({ items, label, limit = 12, selectedKey = '', onSelect }: {
  items: AccuracyEntitySummary[]; label: string; limit?: number; selectedKey?: string; onSelect?: (key: string) => void
}) {
  const visible = items.slice(0, limit)
  if (!visible.length) return <p className="chart-empty">No scored items match the current filters.</p>
  return <div className="ranked-bars" role="list" aria-label={label}>{visible.map((item) => {
    const score = item.accuracy ?? 0
    const content = <><span className="ranked-bar-label"><strong>{item.label}</strong><small>{formatAccuracy(item.accuracy)} · {item.eligiblePoints} points</small></span>
      <span className="ranked-bar-track"><i className={score < 50 ? 'is-low' : score < 75 ? 'is-medium' : ''} style={{ width: `${Math.max(0, Math.min(100, score))}%` }} /></span></>
    return onSelect ? <button type="button" role="listitem" key={item.key} className={selectedKey === item.key ? 'is-selected' : ''}
      onClick={() => onSelect(selectedKey === item.key ? '' : item.key)} aria-pressed={selectedKey === item.key}>{content}</button>
      : <div role="listitem" key={item.key}>{content}</div>
  })}</div>
}

export function DefectReasonBars({ reasons }: { reasons: AccuracyReasonCount[] }) {
  const visible = reasons.filter((item) => item.count > 0)
  const maximum = Math.max(1, ...visible.map((item) => item.count))
  if (!visible.length) return <p className="chart-empty">No defects or unscorable points in this view.</p>
  return <div className="reason-bars">{visible.map((item) => <div key={`${item.classification}-${item.reasonCode}`}>
    <span><strong>{item.reasonCode.replaceAll('_', ' ')}</strong><small>{item.classification.toLowerCase()}</small></span>
    <i><b style={{ width: `${(item.count / maximum) * 100}%` }} /></i><em>{item.count}</em>
  </div>)}</div>
}

export function AccuracyDistribution({ items }: { items: AccuracyEntitySummary[] }) {
  const distribution = buildAccuracyDistribution(items); const maximum = Math.max(1, ...distribution.map((item) => item.count))
  return <div className="distribution-bars" aria-label="Product Accuracy distribution">{distribution.map((item) => <div key={item.key}>
    <span><strong>{item.label}</strong><small>{item.count} products</small></span>
    <i><b style={{ width: `${(item.count / maximum) * 100}%` }} /></i>
  </div>)}</div>
}

export function MissingProductImpact({ overall, matchedOnly }: { overall: AccuracySummary; matchedOnly: AccuracySummary }) {
  return <div className="impact-chart">
    {[['Headline Accuracy', overall], ['Matched-only diagnostic', matchedOnly]].map(([label, summary]) => {
      const value = (summary as AccuracySummary).accuracy ?? 0
      return <div key={label as string}><span><strong>{label as string}</strong><small>{formatAccuracy((summary as AccuracySummary).accuracy)}</small></span>
        <i><b style={{ width: `${Math.max(0, Math.min(100, value))}%` }} /></i></div>
    })}
    <p>Matched-only removes structural product omissions. It is diagnostic and never replaces the headline Accuracy.</p>
  </div>
}
