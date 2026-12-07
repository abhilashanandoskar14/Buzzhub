# AI Output Converter security review

Reviewed locally on 2026-10-01 and verified after frontend-only deployment on 2026-10-02 against the converter implementation based on commit `0f32e6234c84c0f98174af4936325cc94942f215`.

## Data boundary

The converter uses a user-selected browser `File`, reads it into a component-scoped ephemeral memory session and never uses browser persistence. It has no API, fetch, storage or telemetry call. Component cleanup releases workbook, validation and converted-output references on route exit; reset and sign-out clear the same references. Refresh naturally destroys the page process. File contents can still remain in browser-managed memory until garbage collection, and downloaded Excel files remain under the user's normal device/download controls.

React state contains the filename and size, worksheet names, mapping indexes, safe structural counts, duplicate source-row selections and UI status. Source samples, duplicate values, preview values, URLs and Reasoning remain in the ephemeral session for rendering and are not persisted. The page must never be instrumented with payload capture, session replay or value-bearing telemetry without a new security review.

## Input and output safeguards

- Metadata validation restricts inputs to non-empty `.xlsx` files at most 10 MB. Workbook parse failures use a fixed error message that covers unreadable, damaged and password-protected files.
- Required mappings and stable IDs are enforced. Invalid rows are identified by count/source-row number; duplicates block output until every group has an explicit selection.
- Only `http:` and `https:` links up to 2,048 characters become hyperlinks. Other Source values are omitted and summarized by count.
- Report and matrix text is neutralized against formula injection. Full Source URLs and Reasoning are excluded from Conversion Report, though deliberately included as hyperlinks/notes in All Data Points.
- Output is created as a Blob, downloaded through an object URL and promptly revoked. No server receives the file.

## Dependency and bundle assessment

`exceljs-community` `5.2.0` is pinned exactly. It is a maintained ExcelJS-compatible package used because existing `write-excel-file` cannot create both cell hyperlinks and notes. `npm audit --audit-level=high` reports no vulnerability. Parsing and writing are reached through dynamic import from the already route-split converter page, producing a separate lazy chunk; the initial application chunk is unchanged within measurement noise.

The minified browser distribution includes a Node `vm` compatibility shim containing direct `eval`, which produces a Vite warning. Converter operations do not call that shim, and BuzzHub's CSP does not permit `unsafe-eval`. The deployed CSP remains `script-src 'self'` without `unsafe-eval`; the owner completed real workbook parsing and export with no console CSP/runtime error. The warning remains a supply-chain review concern and is not permission to weaken CSP.

The owner completed the private localhost checklist with the real workbook and reported `CONVERTER-LOCAL-PASS`, then repeated the approved workflow on the live CloudFront site and reported `CONVERTER-LIVE-PASS`. The checks covered structure detection, mapping, safe validation, duplicate selection, preview, workbook sheets, colors, links, notes, filename/report behavior, reset and existing-workflow regressions. No source content, identifier, URL, Reasoning, credential or screenshot was provided to the agent.

Deployment used only the existing private website bucket and CloudFront distribution. Exact object parity passed, invalidation `I6EZKKS77I5ZVMJ41THRTZ3TVC` completed, and all routes/assets returned 200. A projected page-view audit record contained only route/source metadata with one-year TTL and valid GSI fields. Recent privacy-safe API/Lambda logs contained no API 5xx, integration failure, Lambda error or sensitive-pattern match. The converter still sends no workbook or output data to those services.

## Residual risks and future work

- A 10 MB compressed workbook can expand substantially in memory. The current implementation does not use a Web Worker, streaming reader or decompression-ratio limit; very large/dense workbooks can temporarily stall or exhaust the tab.
- Excel formula cached results, hyperlinks and comments are untrusted input. The converter does not execute workbook macros or formulas, but users must open exported links deliberately and review downloaded workbooks under normal Office protections.
- The workflow has no durable conversion audit, project persistence, malware scanning or server-side authorization because no file or result leaves the browser. Future persistence requires a separate protected API and data-handling review.
- Real-workbook verification must report only safe counts and visible errors; screenshots, cell values, source links and reasoning must not be shared.
