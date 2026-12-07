# AI Output Converter specification

Status: approved for local implementation, version 1.0.0. The browser workflow and Excel output in this document are authoritative for this milestone. Backend upload, persistence and historical conversion records are outside scope.

## Privacy and lifecycle

- Accept one `.xlsx` workbook no larger than 10 MB and process it entirely in browser memory.
- Never send workbook contents, converted values, names, identifiers, Source URLs or Reasoning to AWS or another endpoint. Existing navigation telemetry remains route-only.
- Keep the source workbook, normalized records and converted output only in component-owned memory. Reset, route exit, refresh and sign-out release those references. Do not use localStorage, sessionStorage or IndexedDB.
- User-facing and application errors contain structural descriptions and safe counts, never cell values. No workbook values are written to application logs.

## Source detection and mapping

BuzzHub first selects a worksheet whose normalized name is `Evidence`, ignoring capitalization, spaces, underscores and hyphens. If none exists, the UI lists available worksheet names and requires a user selection.

Required fields are Company, Data Hive Company ID, Product Name, Data Hive Product ID, Metric and Value. Optional fields are Data Hive Metric ID, Confidence, Source, Reasoning, Captured, Review Status, Blocked, Data Type and Tier. Exact approved aliases include Company Name, Company ID, Product, Product ID, Metric Name, Answer and Metric Value. Multiple exact candidates are ambiguous and require explicit mapping; fuzzy guesses are forbidden. Mapping samples are limited to three distinct values of at most 80 characters.

Data Hive Company ID plus Data Hive Product ID is the stable product key. Names are output descriptions only. Missing IDs or Metric make a row invalid. Metrics are distinct by normalized Metric text, retain first-appearance order and carry Data Hive Metric ID into the report when available.

## Validation and duplicates

Validation reports filename, source sheet, rows, valid and invalid rows, unique company/product/Metric counts, blank Values, Source and Reasoning counts, Confidence counts, duplicate groups, missing identifiers/Metrics, unmapped-column count and warnings. It does not display bulk workbook contents.

A duplicate group is the same Company ID + Product ID + normalized Metric. Conversion is blocked until the user chooses one row from every group. `Select latest Captured` is available only when every timestamp in that group is a valid unambiguous ISO timestamp or Excel date and one row is uniquely latest; it is never applied automatically. The report records selected and excluded source row numbers and identifiers without Source URLs or Reasoning.

## Matrix conversion

`All Data Points` begins with Company, Data Hive Company ID, Product Name and Data Hive Product ID, followed by one column per Metric. Blank Value becomes `Initial Research Needed`; numeric zero remains zero. Safe HTTP(S) Source values become cell hyperlinks, and Reasoning becomes an Excel note. Unsafe or malformed Source values are omitted with a count-only warning.

Cell colors are:

| State | Color |
| --- | --- |
| HIGH | Green |
| MEDIUM | Blue |
| Initial Research Needed | Yellow |
| BLOCKED or an affirmative Blocked field | Red |
| NOT_APPLICABLE | Orange |

An explicit blocked state takes priority. A blank Value with blank Confidence receives Initial Research Needed yellow. Unsupported Confidence text receives no fill rather than being guessed.

## Output workbook and filename

The workbook contains, in order, `All Data Points`, `Conversion Report` and `Legend`. The report contains source metadata, Export info values, structural counts, confidence counts, duplicate decisions, mappings, optional omissions, safe warnings, conversion time and converter version. It excludes complete Source URLs and Reasoning. Text beginning with `=`, `+`, `-` or `@` is neutralized where it could become a spreadsheet formula.

When Export info contains Project and Run/Execution Key, the name is `<sanitized-project>_<sanitized-run>_Converted.xlsx`. Unsafe characters, whitespace and repeated separators become a single underscore; leading/trailing underscores are removed. Otherwise use `<original-base>_Converted_<YYYYMMDD_HHMMSS>.xlsx`.

## Known limitations

- The current workflow is non-persistent and has no project-history entry or backend audit of conversion actions.
- It reads `.xlsx` only; legacy `.xls`, CSV and password-protected workbooks are unsupported.
- Duplicate review can expose the selected group's values on screen as required; researchers must use a private workspace.
- Output Metrics are keyed by Metric text for this version. Metric IDs are retained for future stable mapping but do not override the approved duplicate key.
- Source workbook formulas are read from their cached result when one exists; BuzzHub does not recalculate source formulas.
