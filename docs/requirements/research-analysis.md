# New Analysis Primary-versus-QA specification

Status: implemented locally for deployment review on 2026-10-11. This enhancement does not create durable Projects/Runs or store uploaded research content.

## Import, counting and comparison

Both uploads use one Matrix parser. It discovers identity, global-flag and `C |`/`P |` metric columns, supports reordered older layouts, preserves IDs as strings, and parses anchored `Company name - ID` and `ID - Product name` identities. Keys use Company ID + Metric ID + full subfield identity, plus Product ID for product scope. Order and display names do not control matching. Missing/ambiguous IDs, duplicate keys, conflicting repetitions and worksheet/note mismatches remain visible data quality; conflicts require source correction rather than a first-match or fuzzy fallback.

OOXML discovery is namespace-aware by namespace URI and local name, supporting both default namespaces and arbitrary prefixes across workbooks, worksheets, package relationships, shared strings, comments and rich-text runs. Relationship targets are resolved from their owning part or package root. Malformed XML, a genuinely missing Matrix worksheet and broken worksheet/shared-string/comment relationships produce distinct safe errors.

Each exported subfield counts once. Parent Metric IDs are separately reported. Company subfields are reconciled and counted once per company; product subfields count per product. Exported summary columns remain distinct subfields, and no artificial score-bearing points are created.

Notes supply Value, Updated (timezone preserved), Validated, Researcher ID/name, Comment and URL. Type and Attribute ID are not reported or persisted. `Validated: Yes` is QA activity and the only approved QA reference; `No` is Primary activity; other values are Unknown. Attribution is never inferred from upload slot or comments.

An approved equal value or same flag is a Match. Metric flags use the export's explicit anchored `Flagged: <label>` representation (or an explicit Note flag type); arbitrary prose containing “flag” is not a flag. Original worksheet and Note text remains traceable and labels are discovered dynamically. Different values/flags, flag/value transitions and one-sided explicit no-data are Defects. Empty and standalone `-` are no-data; negative values, zero, false and `No` are values. Both no-data is excluded. Unapproved QA is Awaiting QA. A missing record/column is Unmatched, never a validated blank. Accuracy is Matches / (Matches + Defects); no denominator displays Not available. Other outcomes remain separate. Global flags are deduplicated by entity, reported separately and excluded from metric accuracy.

## Researcher tags, privacy and output

Researchers can independently receive Primary Researcher, QA Researcher, Phone Researcher, Analyst Team and Methodology Team tags. Tags do not alter attribution, eligibility, permissions or scores. Missing IDs remain visible and cannot be remembered. Tag totals may overlap; overall datapoints do not. Workload means attributed datapoints in these snapshots. QA accuracy is “Not available — requires a subsequent review”.

The proposed protected `GET/PUT /app/researcher-tags` API stores only researcher ID, name, tags, team partition and revision. It revalidates Cognito/ACTIVE profile state, derives scope server-side, limits Assistant Managers to their team, allows Administrators only active teams and uses conditional revisions. Uploaded values, notes, comments and URLs never enter this service, logs, telemetry, browser persistence or URLs. Service failure leaves explicit temporary assignments. Reset, sign-out/session teardown, refresh and disposal clear in-memory research content.

Shared filters cover entity/metric names and IDs, subfield, scope, Primary/QA researcher, tag, activity, result, defect, flag and selected Primary/QA Updated dates. They drive totals, detail, researcher and chart views. Defect Details is side-by-side, sorted/paginated and omits comments/URLs.

Every New Analysis table uses the same post-filter compact policy: zero rows show an empty state; one to six show naturally; seven to ten use an approximately six-row scroll area without pagination; more than ten paginate at ten rows while retaining the scroll area only for pages with at least seven rows. Sticky headers, record/page ranges, page selection and keyboard scrolling remain outside calculations. Filter/sort changes reset the relevant table to page one and the scroll top; exports always use the complete full or filtered population rather than a visible page. Researcher tag column actions continue to target every filtered researcher across pages.

Researcher Accuracy prominently shows attributed Primary matches, defects, eligible comparisons and accuracy in a searchable/sortable chart and compact table. Expandable researcher details show tied most/least accurate metrics, companies and products with sample sizes. QA-only researchers remain visible with validated and QA-associated comparison/defect activity, while independent QA accuracy remains unavailable. Missing upload sides never manufacture Unattributed activity. The Primary-versus-QA flag view uses paired horizontal bars on a common zero-based scale plus an accessible Flag/Primary/QA table; displayed labels may remove the redundant `Flagged:` prefix while source/export text remains unchanged. Counts are explicitly deduplicated metric-flag occurrences, not defects. Separate views cover matching/changed/flag-to-value/value-to-flag outcomes and flag-related defects by researcher and metric; every chart follows the shared filters.

Long permitted UI values use bounded, wrapping four-line previews with keyboard/touch “Read more” controls and viewport-bounded complete-text popovers. Imported text remains selectable plain text with line breaks; underlying values and exports are never truncated. Comments and URLs remain export-only.

Full and filtered workbooks contain Dashboard, Analysis Summary, Company Results, Product Results, Metric Results, Comparison Detail, Defect Detail, Researcher Summary, Researcher Tags, Flag Summary, Data Quality and Methodology. Filtered exports record filters. Detail exports keep Primary/QA comments and URLs separate, preserve multiline text and neutralize formulas.

## Release boundary

Deploy the backend before publishing the frontend. Privately verify unauthenticated rejection, Administrator team isolation, Assistant Manager own-team/forged-team behavior, revision conflicts, table encryption and scoped IAM; then verify parsing, restoration, filter/count reconciliation, exports, clearing and desktop layouts. Durable Project/Run ownership, file storage and history remain M2B/M4. Confidence Review is unchanged: Administrator acceptance passed; Assistant Manager checks remain pending.
