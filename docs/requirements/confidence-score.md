# Confidence Score 1.0.0 specification

Status: approved for Milestone 6 local implementation. Confidence estimates how well an AI-extracted datapoint is supported by the available evidence. It is an explainable deterministic diagnostic and **is not a calibrated probability that the value is correct**.

## Input, identity and privacy

The workflow accepts one `.xlsx` Evidence workbook up to 10 MB and reuses AI Output Converter detection, approved aliases, explicit mapping and safe validation. Required fields are Company, Data Hive Company ID, Product Name, Data Hive Product ID, Metric and Value. Confidence, Source, Reasoning and Captured supply scoring evidence.

The atomic datapoint is Company ID + Product ID + normalized Metric. Names remain descriptive. BuzzHub derives a deterministic SHA-256 hash from those three stable fields for protected API association. Names, values, Sources and Reasoning never appear in URLs, telemetry or operational logs.

Workbook bytes and parsed research content remain in browser memory. They are never uploaded or written to browser storage. Reset, refresh, route exit or sign-out releases them. The binary workbook and normalized validation rows are released after calculation; the current page retains only the calculated review detail needed for the active session.

## Formula

| Component | Rule | Maximum |
|---|---|---:|
| Source evidence | Valid local HTTP/HTTPS URL: 30; missing or unsafe: 0 and hard block | 30 |
| Value | Nonblank usable value, including numeric zero: 20; blank or `Initial Research Needed`: 0 and hard block | 20 |
| Reasoning | Nonblank Reasoning: 20; availability only, with no semantic-quality claim | 20 |
| AI label | HIGH 15, MEDIUM 10, LOW 5, BLOCKED 0 and hard block; unknown 0 and requires review | 15 |
| Captured | Valid unambiguous timestamp: 10; missing/invalid: 0 | 10 |
| Duplicate consistency | Unique or exact duplicate 5; human-resolved conflict 2.5; unresolved conflict 0 and hard block | 5 |

Labels normalize Unicode, capitalization, whitespace, underscores and hyphens. Supported `NOT_APPLICABLE`, `NOTAPPLICABLE`, `N/A` and `NA` are equivalent.

An explicit NOT_APPLICABLE value with a valid Source, nonblank Reasoning, valid identity and no unresolved duplicate receives 100, is High and is included in every roll-up. Unsupported NOT_APPLICABLE is Blocked and contributes zero.

Hard blocks are missing/unsafe Source, missing required Value, unresolved conflict, AI label BLOCKED, unsupported NOT_APPLICABLE and invalid identity. A hard-blocked datapoint may display its component total capped at 39.99999, but its final aggregate contribution is zero.

Bands are High 80.00000–100.00000, Medium 60.00000–79.99999, Low 40.00000–59.99999 and Blocked below 40 or any hard block. Displays use exactly five decimals; calculation does not round intermediate values.

## Duplicates and aggregation

Exact duplicate rows collapse into one datapoint and receive 5 consistency points. Conflicting duplicates cannot calculate until a researcher explicitly selects one row; the selected row receives 2.5. BuzzHub never first-matches or automatically uses the newest row.

All datapoints are equally weighted. Product, Company, Metric, Project and Overall Confidence are arithmetic means of final reviewed scores where present, otherwise original calculated scores. Blocked contributes zero and supported NOT_APPLICABLE contributes 100. Poor-confidence points are never excluded.

The summary also reports total and band counts, supported/unsupported N/A, evidence coverage, review completion, override rate, duplicate conflicts and missing Source, Reasoning and Captured counts.

## Review decisions

Approve preserves the calculated score. Correct permits only Value, Source and Reasoning changes and recalculates with the same engine. Reject sets the final score to zero and Blocked. Arbitrary score entry is forbidden.

Every decision requires one of: `EVIDENCE_VERIFIED`, `SOURCE_CONFIRMED`, `SOURCE_REPLACED`, `VALUE_CORRECTED`, `REASONING_UPDATED`, `DUPLICATE_RESOLVED`, `NOT_APPLICABLE_CONFIRMED`, `CONFLICT_UNRESOLVED`, `INSUFFICIENT_EVIDENCE`, `OTHER`. Optional notes are trimmed, stripped of control characters and limited to 500 characters. The original score/components, final score/components, action, reason, reviewer and timestamps remain distinguishable.

## Views and export

The review queue supports search; Company, Product, Metric, band, review-state, reason and reviewer filters; pagination; evidence detail; component explanation; and calculated/final difference. Accessible summaries cover bands, Company/Product/Metric confidence, score distribution, blocked reasons, review progress, overrides and missing evidence. Current-session Analytics identifies Confidence results separately from demonstrations and future persisted summaries.

Excel export uses Dashboard, Confidence Detail, Review Decisions, Methodology and Data Quality sheets. It protects text beginning with `=`, `+`, `-` or `@`, preserves numeric zero and uses the existing lazy spreadsheet dependency. Export contains deliberately reviewed detail; the user controls creation and should treat it as research data.

## Known limitations and calibration

There is no external AI call, semantic Reasoning assessment, Source retrieval, metric-specific freshness model or correctness guarantee. Review persistence requires the reviewed M6 backend deployment. Historical trend analysis requires persisted summary design.

A future QA calibration phase must compare Accuracy outcomes with confidence bands and report Accuracy by band, defect rate by band, calibration gap, precision of the Blocked/Low queue and false-high-confidence rate. Version 1.0.0 must not be marketed as a calibrated probability.
