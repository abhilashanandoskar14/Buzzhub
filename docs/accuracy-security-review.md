# Accuracy workflow security review

**Review date:** 2026-10-01

**Scope:** deployed Milestone 4 browser workflow, pure calculation, charts and Excel export

## Data boundary

- The browser accepts one Primary and one QA `.xlsx`/`.csv` file, each no larger than 10 MB.
- Files are read with browser `File` APIs. `.xlsx` parsing uses lazy-loaded `read-excel-file/universal`; export uses lazy-loaded `write-excel-file/universal`; CSV parsing and the pure engine are local application code. The universal browser-safe paths avoid blob-worker CSP expansion in the existing hosting stack.
- No upload/API call contains source files, filenames, source values, IDs, filters, scores or export content. M2 page navigation continues to send only the exact allowlisted route and empty metadata.
- No source or result data is written to localStorage, sessionStorage, IndexedDB or repository artifacts. The existing launch and theme preferences are unrelated.
- Raw `File` references are removed after validation. Parsed datasets are removed after calculation. A deliberate comparison result remains only in React memory for New Analysis and current-session Analytics, then is released by reset, refresh or sign-out.
- Errors report structure, row numbers and stable reason codes without echoing cell values.

## Calculation and export integrity

- `frontend/src/engines/accuracy/` contains pure deterministic logic with no React, file, network, storage, clock or AWS access.
- Company/product names are descriptive. Only Company ID, Product ID, scope and Metric ID form keys.
- Duplicate keys and inconsistent company metrics are excluded and surfaced; no first-match or silent merge occurs.
- One result supplies KPI cards, charts, filtered tables and Excel export. Charts do not maintain independent KPI formulas.
- Export contains values only when deliberately included. The user can omit Comparison Detail. Workbook text beginning `=`, `+`, `-` or `@` is neutralized against formula injection. Scores are values, not workbook formulas.
- Exported Dashboard charts are static images with visible supporting tables. They are not claimed as editable native Excel charts.

## Dependency review

The stale upstream `exceljs` 4.4.0 package was rejected because its published release is several years old and has unresolved transitive security reports. An initially evaluated active fork passed npm audit but was also rejected after production-bundle inspection proved its current ESM build imports Node-only module, filesystem and stream APIs and would fail in the browser. It is not retained in `package.json`, the lockfile or `node_modules`.

`read-excel-file` 9.3.10 and `write-excel-file` 4.1.1 were selected instead. Both have explicit browser/universal entry points, recent 2026 releases, small dependency sets and zero npm-audit findings at selection time. The writer supports multiple sheets, frozen rows, formatting and browser-native image embedding; exported tables use filters only where the library supports them. Production build inspection shows separate lazy browser-safe chunks with no Node built-in externalization warning, so neither library enters the initial application chunk.

Keep both packages locked, review updates before adoption and rerun parser/export regression tests plus `npm audit`. Browser parsing of adversarial office files remains a potential CPU/memory denial-of-service vector despite the 10 MB size limit; do not treat client validation as sufficient for future server uploads.

## Logging and inspection

Application code does not log files, values, identifiers, metrics or results. Automated fixtures use synthetic labels only. Credential and sensitive-data scans must check the repository without printing matching secret values. Real-file verification reports only approved aggregate totals or a generic visible error; screenshots with research values are not requested.

The owner reported `ACCURACY-LOCAL-PASS` and `LIVE-ACCURACY-PASS` after privately selecting the workbooks. Deployment changed only the existing private website bucket and CloudFront distribution. Post-deployment evidence correlated Administrator profile validation and allowlisted `/new-analysis` and `/analytics` page views across API Gateway, Lambda and the one-year audit table. Projected evidence had valid 365-day TTL and GSI fields, with zero credential/token/password/MFA/source-data patterns, API 5xx/integration errors or Lambda error lines. Workbook contents and calculation results were never sent in these events.

## Residual limitations

- The result is not persisted, server-audited, signed or independently recomputed. It is suitable for the approved local workflow, not durable system-of-record reporting.
- Main-thread XLSX parsing and calculation may briefly block the UI for a 10 MB workbook. A worker is a future performance improvement.
- Safe identity parsing intentionally rejects ambiguous combined labels; broader aliases require approved examples and tests.
- Excel cell comments/notes, formulas without cached results, macros and password-protected workbooks are not calculation inputs. `.xls`, PDF and Word are unsupported.
- Generated downloads leave browser memory at the user's explicit request. Their storage, sharing and deletion are governed outside BuzzHub; omitting Comparison Detail reduces exposure but summaries still contain descriptive company/product labels.
- Future AWS upload/persistence, business-action audit events, hashes and one-year calculation evidence require a separately reviewed backend milestone and AWS write approval.
