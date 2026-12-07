# Accuracy Score specification

**Status:** approved for the local first-release workflow

**Specification version:** `1.0.0`

**Approved:** 2026-09-29

The filename is retained to preserve existing references. This document is no longer a draft. It supersedes the incomplete Accuracy population and blank-handling text in `application-scope.md` for Accuracy Score version 1.0.0.

## Security and execution boundary

- One Primary Research file and one QA Research file are selected manually in the browser.
- The calculation accepts `.xlsx` with a `Matrix` worksheet, or `.csv` containing the equivalent Matrix structure. Each file is limited to 10 MB.
- Parsing, normalization, calculation, filtering, charts and export run in browser memory. Inputs and results are not uploaded, sent to an external endpoint, or stored in localStorage/sessionStorage.
- File names, source values, IDs and results are excluded from URLs and M2 navigation telemetry. No source value is logged.
- Raw `File` references are released after validation. Normalized parsed inputs are released after calculation. The deliberate comparison result may remain in React memory so Analytics can display the current-session result; reset, refresh or sign-out clears it.
- Automated tests contain synthetic identifiers and values only.

## Matrix structure

| Columns | Meaning | Accuracy behavior |
| --- | --- | --- |
| A | Company name and Company ID | Company ID is the matching identifier; name is descriptive output only. |
| B | Product ID and product name | Product ID is the matching identifier; name is descriptive output only. |
| C-F | Metadata | Not scored. |
| G through the last populated metric header | Metrics | Parsed dynamically; there is no `AA` limit. |

Company and Product values must expose a safely separable numeric ID and label. Product values use `<Product ID> - <Product name>`: the parser extracts the leading numeric ID and preserves everything after the first separator as the name, including later hyphens or ` - ` text. Company values expose the numeric Company ID as the final suffix; the parser works from that anchored suffix so hyphens inside the company name remain intact. Ambiguous or empty identities are rejected without including cell contents in an error. Metric headers use `<scope> | <metric ID> - <label>`, for example `P | 7284 - Synthetic label`. `P` is product scope and `C` is company scope. Metrics match by scope plus Metric ID; labels and column position are not keys.

Reject empty, oversized, unsupported, password-protected or unreadable files; a missing Matrix worksheet; fewer than A-G; missing Company/Product/metric headers; unsafe Company/Product identifiers; no valid metrics; and duplicate scope + Metric ID headers. Duplicate Company ID + Product ID rows are handled as review-required exclusions rather than first-matched or merged.

## Atomic scoring units

- Product point: Company ID + Product ID + `P` + Metric ID.
- Company point: Company ID + `C` + Metric ID.
- Product metrics score once per product.
- Company metrics score once per company, even when the company has multiple product rows.
- Before comparing a company metric, every product row for the company in each file must have one consistent canonical value. An inconsistency in either file excludes that company metric as `INCONSISTENT_COMPANY_METRIC` and makes the run `REVIEW_REQUIRED`.
- All eligible points have equal weight. Correct earns `1`; Defect earns `0`; there is no partial credit.

```text
Overall Accuracy = Correct eligible atomic points / Total eligible atomic points × 100
```

The numerator and denominator are integer counts. Intermediate counts and calculations are not rounded. Displayed percentages use exactly five decimal places. The overall score is never an average of group percentages.

## Canonical comparison

| Input behavior | Result |
| --- | --- |
| Leading/trailing whitespace | Trimmed. |
| Repeated internal whitespace | Collapsed. |
| Unicode | Safely normalized with NFKC before comparison. |
| Ordinary categorical text | Case-insensitive exact semantic match; partial text is a defect. |
| Native number and equivalent numeric text | Equal, including `100` / `100.0` and grouped digits. |
| Units and currencies | Numeric value and normalized unit must both match. `100 USD` / `100 EUR` is a defect. |
| Zero | Valid; matches equivalent numeric zero with the same unit only. |
| Valid dates | Calendar dates compare independent of display format. |
| Ambiguous numeric date | Unscorable `AMBIGUOUS_DATE`; day/month are never silently swapped. |
| `N/A`, `NA`, `Not Applicable` | One canonical value, case-insensitive. |
| `-` | Explicit dash value; matches only dash. |
| Approved flags | Full canonical flag text is compared case-insensitively. Distinct flag reasons remain distinct. |
| QA blank, including both blank | Unscorable `QA_MISSING_VALUE`; excluded from denominator and never correct. |
| Primary blank with populated QA | Defect `PRIMARY_MISSING_VALUE`. |

Approved flags include `Flagged: No data for this product`, `Flagged: No data for this company`, and `Flagged: Answer does not fit methodology constraints - Product`. Flag versus a researched value, or different flags, is a defect.

## Missing records and metrics

- Build the union of Company ID + Product ID keys and the union of scope + Metric ID headers.
- A QA-only product creates one `MISSING_PRIMARY_PRODUCT` defect for every applicable product metric.
- A Primary-only product creates one `PRIMARY_ONLY_PRODUCT` defect for every applicable product metric.
- Structural product defects do not duplicate company-level metric points.
- A QA metric absent from Primary creates an eligible `MISSING_PRIMARY_METRIC` defect for applicable entities when QA has an authoritative populated value.
- A Primary metric absent from QA is `QA_MISSING_METRIC`, unscorable. Primary is not assumed wrong without a QA metric.
- QA blanks remain unscorable even when Primary lacks the corresponding metric.
- A company present only in QA or only in Primary receives the analogous company-level structural defect once per applicable company metric.

## Duplicates and data quality

Company ID + Product ID must be unique inside each file. A duplicated key is never first-matched or merged. All product metric points for that key are excluded as `DUPLICATE_PRODUCT_KEY`, duplicate source row numbers and excluded-point coverage are reported, unaffected unique keys continue, and the run is `REVIEW_REQUIRED`.

Stable reason codes are business keys: `MATCH`, `VALUE_CHANGED`, `PRIMARY_MISSING_VALUE`, `QA_MISSING_VALUE`, `MISSING_PRIMARY_PRODUCT`, `PRIMARY_ONLY_PRODUCT`, `MISSING_PRIMARY_COMPANY`, `PRIMARY_ONLY_COMPANY`, `MISSING_PRIMARY_METRIC`, `QA_MISSING_METRIC`, `DUPLICATE_PRODUCT_KEY`, `DUPLICATE_METRIC`, `INVALID_COMPANY_ID`, `INVALID_PRODUCT_ID`, `INCONSISTENT_COMPANY_METRIC`, `AMBIGUOUS_DATE`, and `UNSCORABLE`. Display wording is not a business key.

## Aggregation and coverage

- Product Accuracy: correct eligible product-scope points divided by eligible product-scope points for that product.
- Company Accuracy: eligible product points for the company's products plus each eligible company metric once, using their combined correct count and denominator.
- Metric Accuracy: product metrics across products; company metrics across companies.
- Matched-only Accuracy: eligible points whose product/company entity is present in both files. It is diagnostic and never the headline KPI.
- Product Coverage: unique products present in both files divided by the unique QA product universe.
- Unscorable points have a null score contribution; they never appear as correct or numeric zero.

The Accuracy distribution bands are: below 50%; 50% to below 75%; 75% to below 90%; and 90% to 100%.

## Result schema and UI

The pure engine returns run status, source statistics, metric definitions, overall and matched-only summaries, product coverage, company/product/metric summaries, comparison rows, data-quality issues and defect-reason counts. Comparison rows contain Company/name ID, optional Product/name ID, scope, Metric ID/name, Primary value, QA value, classification, reason code, points earned and points possible.

The Results view provides fixed complete-run KPI cards; correct/defect donut; ranked company, product and metric charts; defect reasons; distribution; missing-product impact; shared filters; and a paginated comparison table. Filtered charts and detail use one filtered result selector. The headline overall KPI remains the complete run.

## Excel export

Worksheet order is Dashboard, Summary, Company Results, Product Results, Metric Results, optional Comparison Detail, and Data Quality. Dashboard charts are static PNG snapshots produced from the same result as their visible support tables; they are not editable native Excel charts. Tables use frozen headers, readable widths and `0.00000%` numeric formats. The selected writer does not expose an AutoFilter option, so exported sheets do not preapply Excel filters.

The user can omit Comparison Detail to keep Primary/QA comparison values out of the workbook. No formulas are used to recalculate scores. Text beginning with `=`, `+`, `-` or `@` is prefixed safely to prevent spreadsheet-formula injection. Filenames contain only a sanitized project name and local timestamp, never source filenames. The workbook contains no credentials, tokens, application configuration, hidden source sheets or source workbook copies.

## Verified anonymized examples

- Example A: one matched product, 20 product metrics, 12 correct, 8 defects, `60.00000%`.
- Example B: one matched product, 20 product metrics, 15 correct, 5 defects, `75.00000%`.
- Example C: one QA-only product, 20 product metrics, 0 correct, 20 defects, `0.00000%`.

Automated synthetic tests independently cover those examples and the normalization, missing, duplicate, scope, order and rounding boundaries above.

## Safe expected result for owner-selected workbooks

No source company/product names, IDs or raw values are recorded here. The approved safe totals are: Primary 18 companies / 26 products; QA 18 companies / 29 products; 20 product metrics and one company metric; 580 product points with 335 correct / 245 defects; 18 company points with 16 correct / 2 defects; 598 total points with 351 correct / 247 defects; overall `58.69565%`; 187 changed-value defects; 60 missing-Primary-product defects; three QA-only products; 538 matched-only eligible points with 351 correct / 187 defects; matched-only `65.24164%`; and product coverage 26 / 29, `89.65517%`.

## Audit and known limitations

M2 records allowlisted route-level navigation only. This local milestone does not expand the audit allowlist and sends no file or result metadata. A future protected backend must record safe operation metadata, hashes, counts, specification version, outcome status and secure output references with one-year retention; it must never record raw inputs or full output values.

The current workflow is intentionally non-persistent and browser-only. Refresh loses the result; historical trends are unavailable; large parsing/calculation work is not yet moved to a worker; Excel charts are static; Excel notes in C-F or cell comments are outside version 1.0.0 scoring; and no authoritative productivity or Confidence formula is implemented. Production upload, persistence, cross-device history and backend recomputation require separately reviewed milestones.
