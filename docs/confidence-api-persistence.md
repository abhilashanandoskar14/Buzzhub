# Confidence Review API and persistence design

## Routes

- `GET /app/confidence/reviews?projectRunId=<64 hex>&teamId=<active team>&limit=<1-50>&cursor=<opaque>` returns a bounded Query result. It never uses Scan. Assistant Manager team input must equal the verified profile team.
- `PUT /app/confidence/reviews/{datapointHash}` creates or revises one reviewed datapoint with an expected revision and idempotency UUID.
- `POST /app/confidence/events` accepts only team-scoped session-started or calculation-completed telemetry with exact safe count/status metadata.

All routes extend the existing HTTP API, use the existing Cognito authorizer and require `aws.cognito.signin.user.admin`. CORS adds PUT for the current CloudFront and localhost origins only.

## Table

`buzzhub-dev-confidence-reviews` uses `PK=TEAM#<verified team>#PROJECT#<opaque project/run hash>` and `SK=DATAPOINT#<opaque datapoint hash>`. Team ownership is therefore enforced in the key rather than by filtering a browser-selected attribute. Items store team, server-validated original components/score/band, action, controlled reason, private note, correction patch, server-derived final components/score/band, reviewer sub, timestamps, revision, idempotency key and TTL. Queries use the table partition key; no GSI or Scan is needed.

The table is on-demand, AWS-managed encrypted and expires records after 365 days. The development resource follows the stack's DESTROY convention without PITR. Production requires RETAIN, deletion protection and recovery protection.

`projectRunId` is an opaque association inside the verified team partition, not a browser-supplied authorization grant. Assistant Managers can address only their current ACTIVE profile team; Administrators can address an explicitly selected active team. All users in a team share that team's project scope under the approved first-release role model. M2B/M4 must replace the current opaque association with a durable Project/Run record and verify its stored owning team before exposing project metadata, files or history. M6 does not create a project registry, accept a browser team as authority, or grant cross-team access.

## Validation and concurrency

Payloads reject duplicate JSON keys, wrong content type, bodies over 12 KB, unknown fields, malformed hashes/UUIDs, unsupported actions/reasons/labels/duplicate states and oversized corrections. Optional notes strip control characters and stop at 500 characters.

The Lambda recomputes Confidence 1.0.0. A new item requires revision 0 and `attribute_not_exists`; updates require the current revision. Each idempotency UUID is bound to a SHA-256 fingerprint of the normalized request. An exact retry returns the existing revision and server-derived result without another review-table write; reuse with a different payload returns 409. Conditional failures return 409 without overwriting the winner. The browser retains the same key for an unconfirmed retry, loads every bounded page, rejects malformed server data and restores the correction patch plus final components.

## IAM and cost

The 128 MB ARM Lambda has an eight-second timeout and a dedicated 30-day log group. IAM permits GetItem on USER/TEAM access keys, GetItem/PutItem/Query on TEAM-scoped review partitions, PutItem on USER audit partitions and its own log stream writes. It has no Cognito administration, Scan, delete or wildcard-resource permission.

Expected cost is usage-based: one small on-demand table plus short Lambda/API invocations and low-volume audit writes for at most 25 users. Idle compute cost is zero; storage and request charges should remain small at the initial workload. There is no AI, Source retrieval or new fixed-price service.

## Reviewed AWS change set

Target: account `598002034620`, region `ap-south-1`, profile `buzzhub-admin`, stack `BuzzHubAuthDevStack`.

The offline template comparison against published HEAD contains 12 resource additions, one in-place CORS update, zero replacements and zero removals:

- DynamoDB table `buzzhub-dev-confidence-reviews`: PAY_PER_REQUEST, AWS-managed encryption, `PK`/`SK`, TTL on `expiresAt`, no GSI, PITR/deletion protection disabled for the development convention and DESTROY on stack removal.
- Lambda `buzzhub-dev-confidence-review`: Python 3.14 ARM64, 128 MB, eight-second timeout, dedicated 30-day log group.
- One scoped IAM role and inline policy: access-table `GetItem` for `USER#*`/`TEAM#*`; review-table `GetItem`/`PutItem`/`Query` for `TEAM#*`; audit-table `PutItem` for `USER#*`; own log writes. No Scan, DeleteItem, Cognito administration or wildcard resource.
- One HTTP API Lambda integration; JWT-protected GET review, PUT review and POST event routes; three route-scoped Lambda invoke permissions.
- Existing HTTP API CORS adds `PUT`; origins and headers remain unchanged. One table-name stack output is added.

No user, group, MFA, existing table, retention, hosting, CloudFront, S3 or Cognito configuration is changed. After owner-completed SSO authentication on 2026-10-11, the live read-only `--no-change-set` diff confirmed the expected 12 additions, one CORS update, zero replacements and zero removals. No change set or AWS write was created.

## Deployment record

The owner authorized the reviewed deployment on 2026-10-11. These commands were run against account `598002034620` in `ap-south-1`:

```powershell
aws sso login --profile buzzhub-admin
aws sts get-caller-identity --profile buzzhub-admin --region ap-south-1
cdk diff BuzzHubAuthDevStack --no-change-set --profile buzzhub-admin
cdk deploy BuzzHubAuthDevStack --profile buzzhub-admin --require-approval never
```

The refreshed diff still contained exactly 12 additions, one CORS update, zero replacements and zero removals. `BuzzHubAuthDevStack` reached `UPDATE_COMPLETE` at `2026-10-10T19:33:52.983000+00:00`, and the post-deployment no-change-set diff contained zero differences. After backend verification, the tested frontend was published from the repository root:

```powershell
.\scripts\deploy-frontend.ps1 -AwsProfile buzzhub-admin -AwsRegion ap-south-1 -StackName BuzzHubHostingDevStack
```

The build and upload passed, CloudFront invalidation `I2WRK5DFHPWJNE93EV0F9W299E` completed, and the script received HTTP 200 from `https://d2cd2oc9mvzuli.cloudfront.net`.

## Deployment verification

Completed live checks:

1. CloudFormation is `UPDATE_COMPLETE`; the post-deployment no-change-set diff is empty.
2. The table is ACTIVE/PAY_PER_REQUEST with AWS-managed KMS encryption, ENABLED `expiresAt` TTL, `PK`/`SK`, and no GSI. The Lambda is active Python 3.14/ARM64, 128 MB/eight seconds, with 30-day logs.
3. All three routes use the existing Cognito JWT authorizer, issuer, client audience and `aws.cognito.signin.user.admin` scope. Invoke permissions contain only their exact route ARNs.
4. The Lambda role has no attached managed policy. Its inline actions and DynamoDB leading-key conditions match the reviewed access, review, audit and log permissions; there is no Scan, delete or Cognito administration action.
5. Unauthenticated GET/PUT/POST requests each returned 401. Approved-origin PUT preflight returned 204 with GET/POST/PUT and authorization/content-type only.
6. The published root and direct Confidence route return 200. The deployed Confidence chunk references the protected routes; `index.html` is no-cache, assets are immutable, and HSTS/CSP/frame protections remain.

The owner reported **`SAVE-RESTORE-PASS`** on 2026-10-11 for the private Administrator save and refresh/restoration checks. No private request or workbook content was shared or retained.

The owner reported **`CORRECTION-RESTORE-PASS`** on 2026-10-11 for private controlled-correction save, refresh and restored server-recalculated score/band. No correction or research content was shared or retained.

The owner reported **`EXACT-REPLAY-PASS`** on 2026-10-11: a private exact PUT replay returned HTTP 200 with `status=IDEMPOTENT` and the same revision. No request, token or payload content was shared or retained.

The owner reported **`CHANGED-PAYLOAD-REJECT-PASS`** on 2026-10-11: private reuse of that idempotency key with a changed payload returned HTTP 409 `IDEMPOTENCY_KEY_REUSED` without a new revision. No request, token or payload content was shared or retained.

The owner reported **`ADMIN-TEAM-ISOLATION-PASS`** on 2026-10-11: a private Administrator check confirmed a Team A decision was absent under Team B and returned under Team A for the same workbook association. No team name, datapoint hash or response content was shared or retained.

Still requiring private signed-in acceptance:

1. An approved Assistant Manager account is required to verify own-team save/read and a forged different-team request returning 403. An Administrator cannot prove this denial because Administrators are intentionally allowed to address active teams. This check remains pending and is not marked passed.
2. Disabled/inactive-profile checks would require separately approved account mutation and are not part of this deployment acceptance.
3. Record only pass/fail markers plus safe HTTP statuses/request IDs. Do not record tokens, workbook fields, Sources, Reasoning, corrections or private notes.

## Rollback

- Preferred operational rollback: republish the previous known-good frontend build. Leave the new backend resources idle so saved review decisions remain available; there is no fixed compute charge.
- If the Lambda is defective but frontend rollback is insufficient, deploy a reviewed handler-only fix or remove/disable the three Confidence routes in a separately reviewed stack update while retaining the table.
- Full template rollback to published HEAD removes the three routes, integration, permissions, Lambda, role/policy, log group and table and reverts CORS. Because the development table is `DESTROY`, that rollback permanently deletes saved decisions. Export/retain approved data first and obtain a new destructive AWS-write approval; never use `cdk destroy` for this rollback.
- After any rollback, verify the previous frontend, unauthenticated route behavior, stack status and absence of unexpected changes. Record whether the Confidence table was retained or deleted.
