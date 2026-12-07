# BuzzHub First-Release Application Scope

## 1. Product Purpose

BuzzHub Web is a serverless research-quality, KPI analytics, and AI-assisted
data-review application.

It will allow the Forbes Advisor research team to:

- Upload Primary Research and QA Research files.
- Validate and normalize research data.
- Compare Primary values against QA reference values.
- Calculate Accuracy and productivity KPIs.
- Convert manually uploaded AI output into an approved research structure.
- Calculate explainable AI confidence scores.
- Review previous projects.
- Explore interactive analytics.
- Download highlighted comparison outputs.

## 2. First-Release Users

The first release is designed for:

- Up to 25 active users.
- Users located primarily in India.
- Users with verified `@forbesadvisor.com` email addresses.
- Administrator and Assistant Manager roles.
- Team-scoped project access.

## 3. First-Release Navigation

The application will include the following tabs:

1. Home
2. New Analysis
3. Projects and History
4. Analytics
5. AI Output Converter
6. Confidence Review
7. Master Data
8. User Administration
9. Settings
10. Help and Guides

## 4. Home

The Home page will provide:

- User greeting.
- Role and assigned team.
- Quick actions.
- Recent projects.
- Processing-status summary.
- Accuracy summary.
- Project and file alerts.
- Navigation cards for major workflows.

Administrators will see organization-wide summaries.

Assistant Managers will see assigned-team summaries.

## 5. New Analysis

The New Analysis workflow will collect:

- Vertical
- Project name
- Project type
- Start date
- End date
- Project analyst
- Assigned team
- Researcher-count mode
- Primary researcher count
- QA researcher count
- Primary research time
- QA research time
- Primary file
- QA file

### 5.1 Initial verticals

The initial vertical values are:

- Finserv
- Home
- Legal
- Education

Verticals and teams are separate concepts even when they initially use the same
names.

### 5.2 Project types

Initial project types:

- New Project
- Recurring Project

### 5.3 Date requirements

Dates must support:

- Calendar selection.
- Manual `yyyy-MM-dd` entry.
- Invalid-date validation.
- End date not earlier than start date.

### 5.4 Researcher counts

Researcher-count mode must support:

- Auto detection.
- Manual override.

Detected researcher counts must be displayed only after successful file
extraction.

### 5.5 File restrictions

Initial supported uploads:

- Excel
- CSV
- PDF
- Word

Maximum size per file:

- 10 MB

Expected initial volume:

- Fewer than 50 files per month

The detailed supported extensions and file-validation rules will be defined
before the upload module is implemented.

## 6. Research File Structure

For structured comparison workbooks, columns A–F are fixed:

| Column | Required field |
|---|---|
| A | Company |
| B | Product |
| C | Company Exclusion Status |
| D | Company Status Notes |
| E | Product Exclusion Status |
| F | Product Status Notes |
| G onward | Research metrics |

Validation must identify:

- Missing required columns.
- Blank metric headers.
- Duplicate metric headers.
- Duplicate Company and Product combinations.
- Empty metric cells.
- Unreadable files.
- Unsupported formats.
- Primary and QA files that are the same file.

## 7. Excel Note Extraction

For each metric cell from column G onward, BuzzHub must extract the cell value
and supported Excel note metadata.

Expected note fields include:

- Value or flag
- Type
- Attribute ID
- Updated
- Validated
- Expired
- Researcher
- Comment
- URL

Extraction results must include:

- Total datapoints
- Empty cells
- Total flags
- Counts by flag type
- Distinct Primary researchers
- Distinct QA researchers

Interpretation:

- `Validated: No` represents Primary Research.
- `Validated: Yes` represents QA Research.

## 8. Superseded Accuracy Comparison Draft

> Superseded by Accuracy Score specification 1.0.0 in
> `accuracy-calculation-draft.md` (legacy filename). The historical text below
> is retained only to show the earlier note-based proposal and is not the
> implemented scoring rule.

QA is the reference dataset.

Comparison sequence:

1. Match Company and Product.
2. Match the corresponding metric header.
3. Identify eligible Primary and QA note records.
4. Normalize values using the approved rules.
5. Compare Primary against QA.
6. Classify the result.
7. Calculate project KPIs.

Only matching Company, Product, and Metric combinations with:

- Primary `Validated: No`
- QA `Validated: Yes`

are eligible for direct comparison.

## 9. Superseded Normalization Draft

| Comparison | Result |
|---|---|
| `ABC` versus `abc` | Equal |
| Leading or trailing whitespace | Ignored |
| Blank versus blank | Equal |
| Blank versus `N/A` | Different |
| `0` versus blank | Different |
| `1,000` versus `1000` | Equal |
| Equivalent recognized dates | Equal |
| `25%` versus `0.25` | Different under the approved rule |

Additional normalization rules must be documented and tested before being
introduced.

## 10. Superseded Classification Draft

Every comparison datapoint will be classified as:

- Correct
- Changed

The project summary will report:

- Correct
- Changed
- Total

Missing Primary-side products or metrics must be treated as Changed.

Changed or missing comparison cells must be highlighted using a light-red fill
in the generated comparison workbook.

## 11. Approved Accuracy Score version 1.0.0

QA is authoritative. Product metrics are keyed by Company ID + Product ID +
`P` + Metric ID. Company metrics are keyed by Company ID + `C` + Metric ID and
score once per company after within-file consistency validation. Columns C-F
and Excel note metadata are not scored by version 1.0.0.

Every eligible atomic point has equal weight: correct earns one, defect earns
zero, and there is no partial credit. QA blanks, ambiguous dates, duplicate-key
points and inconsistent company metrics are unscorable and excluded from the
denominator. Primary blanks with populated QA are defects. QA-only and
Primary-only products create one structural defect per applicable product
metric.

`Overall Accuracy = Correct eligible atomic points / Total eligible atomic points × 100`.

Do not average company, product or metric percentages. Keep unrounded counts
and calculations; display percentages to five decimal places. Matched-only
Accuracy is diagnostic. Product Coverage is matched products divided by the QA
product universe.

The local calculator supports `.xlsx` Matrix worksheets and equivalent `.csv`
tables up to 10 MB. PDF and Word are not Accuracy calculation inputs. Files are
processed only in browser memory. Results are non-persistent and no file or
result values are included in M2 navigation telemetry. See the approved
Accuracy specification for all normalization, missing/duplicate behavior,
outputs, charts, export, privacy boundaries and safe expected totals.

## 12. Superseded Incomplete Accuracy KPI Draft

The QA dataset defines the comparison population.

Historical incomplete expression:
Total Datapoints = QA Products × QA Metrics

## 13. Confidence Score and Review 1.0.0

Confidence Review accepts the Converter Evidence structure locally and scores each Company ID + Product ID + Metric datapoint with the approved 100-point evidence-support formula. Source, Value, Reasoning, AI label, Captured timestamp and duplicate consistency contribute explicit components. Missing/unsafe evidence and other hard blocks contribute zero to roll-ups. Supported NOT_APPLICABLE contributes 100.

Researchers resolve conflicting duplicates, inspect evidence and component explanations, then approve, correct or reject using controlled reasons. Corrections recalculate the same formula; arbitrary manual scores are prohibited. Current-session charts and Excel export are available. The complete normative rules are in `confidence-score.md`.

The deterministic score is not a probability of correctness. QA calibration and historical Confidence trends remain future work.
