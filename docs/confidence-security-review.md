# Confidence Score and Review security review

## Data boundary

Confidence workbook parsing, mapping, duplicate resolution, scoring, charts and export execute locally. The application does not fetch Source URLs or call an AI service. Workbook content is absent from localStorage, sessionStorage, IndexedDB, URLs and navigation telemetry. Component unmount, reset, refresh and sign-out release the active workbook session. Synthetic fixtures are the only repository test data.

The browser sends only an opaque project/run hash, opaque datapoint hash, authoritative-session team selection, score signals/components, controlled action/reason, an optional private note and an explicit correction patch. It never sends the complete workbook or unreviewed rows. Corrections may contain Value, Source and Reasoning because durable reviewed decisions require them; the endpoint bounds each field and never logs request bodies.

## Trust and authorization

API Gateway uses the existing Cognito JWT authorizer. The Confidence Lambda repeats the established fail-closed current-user validation against Cognito and the ACTIVE DynamoDB profile, including normalized email, team, role and group consistency. Assistant Managers can write/read only their profile team. Administrators can use active teams. Existing records cannot be moved between teams.

The server recomputes original and corrected scores from strict signals and correction fields. It rejects browser-supplied component/score inconsistencies, free-form reason codes, arbitrary scores, overlong notes and unknown fields. Conditional writes enforce revisions; an opaque UUID idempotency key bound to the normalized request fingerprint prevents an altered payload from masquerading as a retry.

## Storage and audit

The dedicated DynamoDB table uses PAY_PER_REQUEST, AWS-managed encryption and 365-day TTL. Development uses DESTROY consistently with the current stack. Production must use RETAIN, deletion protection, point-in-time recovery and backup/recovery validation before production approval.

General audit records contain only opaque IDs, action, controlled reason, bands, team, status and request ID. They exclude values, Sources, Reasoning, private notes, workbook names and bodies. Operational logs retain for 30 days and the handler emits no payload logging. API access logs remain privacy-safe and omit IP, user agent, body, query and authorization data.

## Residual risks

- Corrected Value, Source and Reasoning are deliberately stored in the protected review table and therefore require data-owner handling controls and one-year deletion expectations.
- AWS-managed encryption does not provide application-field encryption; stronger key control can be considered for production.
- The current opaque project/run ID is derived from Export info when available or generated in memory. It is an association inside the server-verified team partition, not an authorization grant. There is no durable Project service yet; M2B/M4 must validate a stored Project/Run owner before exposing project metadata, files or history and must reconcile these opaque runs without weakening team isolation.
- Review persistence and safe audit events cannot be verified live until the M6 backend is deployed.
- The existing spreadsheet library emits a build-time direct-eval compatibility warning, but the lazy browser path passed prior live strict-CSP verification. CSP remains unchanged and unsafe-eval is not enabled.
