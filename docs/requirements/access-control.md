# BuzzHub Access-Control Requirements

## 1. Purpose

This document defines the approved registration, authentication, authorization,
team-access, and administrative-access requirements for BuzzHub Web.

Authorization must be enforced by the backend. Hiding a page or button in the
frontend is not sufficient security.

## 2. Registration

### 2.1 Registration method

Users may self-register through the BuzzHub registration page.

### 2.2 Approved email domain

Only email addresses with the following exact domain are permitted:

- `forbesadvisor.com`
- `marketplace.co`

Domain validation must:

- Be case-insensitive.
- Trim leading and trailing whitespace.
- Validate the complete email address.
- Compare the normalized domain exactly.
- Reject all unapproved domains.
- Be enforced on the server, not only in the browser.

Examples:

| Email | Result |
|---|---|
| `user@forbesadvisor.com` | Allowed |
| `USER@FORBESADVISOR.COM` | Allowed |
| `user@marketplace.co` | Allowed |
| `USER@MARKETPLACE.CO` | Allowed |
| `user@othercompany.com` | Rejected |
| `user@forbesadvisor.com.example.com` | Rejected |
| `user@subdomain.forbesadvisor.com` | Rejected |
| `user@marketplace.co.example.com` | Rejected |
| `user@subdomain.marketplace.co` | Rejected |

### 2.3 Email verification

A user must verify their email address before receiving application access.

Until verification is complete, the user must not be able to:

- Create a project.
- View projects.
- Upload or download files.
- View analytics.
- Access Master Data.
- Access administrative functions.

### 2.4 Default role

Every verified self-registered user receives the following default role:

- `AssistantManager`

A user must never be able to select or assign their own role.

The `Administrator` role may only be granted or removed by an existing
Administrator.

## 3. Teams

### 3.1 Initial teams

The initial active teams are:

- Finserv
- SMB
- Education
- Home
- Health

Legal remains stored but inactive and must not appear in registration.

Administrators may add more teams later.

### 3.2 Registration selection

The registration page must display an active-team dropdown.

Users must select one active team before completing registration.

Free-text team entry is not permitted.

### 3.3 Team access activation

After the user verifies their approved email address:

- The account becomes active immediately.
- The selected team becomes the user's assigned team.
- The user receives the `AssistantManager` role.
- Team-scoped project access becomes available.

### 3.4 Team changes

Users must not be able to change their own team.

Only an Administrator may:

- Change a user's team.
- Activate or deactivate a team.
- Create a team.
- Rename a team.
- Reassign users from a deactivated team.

Every team change must be recorded in the audit log.

### 3.5 Team deactivation

A deactivated team:

- Must not appear in the registration dropdown.
- Must not accept new project assignments.
- Must retain its historical projects and audit records.
- Must not be permanently deleted while referenced by users or projects.

The handling of active users assigned to a deactivated team must be presented
to the Administrator before deactivation is completed.

## 4. Roles

BuzzHub initially supports two roles:

- `Administrator`
- `AssistantManager`

### 4.1 Administrator

An Administrator may:

- Access every project across all teams.
- Create, view, edit, archive, and process projects.
- View organization-wide analytics.
- Manage users.
- Activate and deactivate users.
- Assign and remove roles.
- Assign and change user teams.
- Create, rename, and deactivate teams.
- Manage platform configuration.
- Manage approved email domains in a future release.
- Access audit records.
- Manage Master Data, subject to the final Master Data specification.

### 4.2 Assistant Manager

An Assistant Manager may:

- Access projects belonging to their assigned team.
- Create projects for their assigned team.
- Upload approved file types.
- Run file validation and analysis.
- Run Primary-versus-QA comparisons.
- View Accuracy KPI results.
- Use the AI Output Converter.
- Review confidence-score results.
- View team-scoped project history.
- View team-scoped analytics.
- Download outputs belonging to their team.

An Assistant Manager must not:

- Access projects belonging to another team.
- Change their own role.
- Change their own team.
- Manage other users.
- Create, rename, or deactivate teams.
- Grant Administrator access.
- Change platform-wide security settings.
- View organization-wide data unless promoted to Administrator.

## 5. Project Visibility

### 5.1 Administrator visibility

Administrators may access all projects across all teams.

### 5.2 Assistant Manager visibility

Assistant Managers may access only projects assigned to their current team.

Team authorization must be verified on every protected backend request.

The backend must not trust a team identifier sent by the browser without
checking it against the authenticated user's stored team.

### 5.3 Existing projects after a team change

When an Administrator moves a user to another team:

- The user loses access to the previous team's projects.
- The user receives access to the new team's projects.
- Project ownership history must remain unchanged.
- The team change must be captured in the audit log.

## 6. Application Tabs and Access

| Tab | Administrator | Assistant Manager |
|---|---|---|
| Home | All-team summary | Assigned-team summary |
| New Analysis | All teams | Assigned team |
| Projects and History | All projects | Assigned-team projects |
| Analytics | Organization-wide | Assigned-team analytics |
| AI Output Converter | All teams | Assigned team |
| Confidence Review | All teams | Assigned team |
| Master Data | Full access | Permission to be finalized |
| User Administration | Full access | No access |
| Settings | Platform and personal settings | Personal settings only |
| Help and Guides | Access | Access |

Confidence workbook calculation remains browser-local for both roles. Protected review reads and decisions use the existing verified Cognito/API profile: Administrators may select any active team, while Assistant Managers are fixed to their ACTIVE profile team. The backend includes the verified team in every review partition key and denies cross-team reads, updates, inconsistent profiles and inactive users. Browser-supplied team or role data never overrides the verified profile.

The Assistant Manager's detailed Master Data permissions must be confirmed
before that module is implemented.

## 7. Authentication

Amazon Cognito will provide application authentication.

Required capabilities:

- Self-registration.
- Email verification.
- Password recovery.
- Session-token management.
- Optional multi-factor authentication.
- Server-side domain validation.
- User-group or role claims.
- Account deactivation.
- Secure logout.

MFA must be available to every user but is not mandatory in the first release.

## 8. Administrative Controls

The User Administration page must allow Administrators to:

- View registered users.
- Search and filter users.
- View registration and last-login status.
- Activate or deactivate users.
- Assign roles.
- Assign teams.
- View whether MFA is configured.
- View relevant audit history.

Administrators must not be able to view:

- User passwords.
- MFA secrets.
- Authentication codes.
- Password-reset codes.

## 9. Audit Requirements

The following events must be recorded:

- Registration initiated.
- Email verified.
- Registration completed.
- Login success and significant login failures.
- User activated or deactivated.
- Role assigned or removed.
- Team assigned or changed.
- Team created, renamed, or deactivated.
- Project created, updated, archived, or deleted.
- File uploaded, processed, downloaded, or removed.
- Analysis started, completed, or failed.
- Administrative setting changed.

Audit records must include:

- Event type
- Acting user
- Affected user or resource
- Timestamp in UTC
- Team, where applicable
- Outcome
- Non-sensitive event details

Passwords, tokens, MFA secrets, file contents, and credentials must never appear
in audit logs.

## 10. Initial Administrator

The first Administrator must be created or promoted through a controlled
deployment or administrative procedure.

Self-registration must never automatically grant Administrator access.

## 11. Security Requirements

- All access must use HTTPS.
- S3 buckets must block public access.
- Project files must use short-lived presigned URLs.
- API requests must validate Cognito tokens.
- API authorization must validate both role and team.
- Cross-team access attempts must be rejected.
- Sensitive credentials must not be stored in GitHub.
- Application secrets must not be placed in frontend code.
- Logs must exclude tokens and sensitive file contents.

## 12. M2 authenticated API and audit foundation

The existing HTTP API keeps GET /public/teams public. GET /app/me and POST /app/audit/events require the existing Cognito pool/client JWT authorizer and access-token scope. GET /app/audit/events additionally requires matching Administrator profile and Administrators group server-side.

Load USER#<verified Cognito sub>/PROFILE with a consistent read. Require ACTIVE status, normalized approved email and emailNormalized consistency, valid role, matching Cognito attributes/group and an active matching team. Deny and audit missing/inactive/inconsistent profiles. Derive all identity, role, team, permissions, request IDs and UTC timestamps on the server. Administrators receive all-project scope; Assistant Managers receive their team scope. Future business handlers must enforce those permissions themselves.

Return only userId, fullName, email, teamId, role and permissions from /app/me; the frontend must never substitute cached roles after server validation failure. Audit outages and identity/profile validation failures deny access.

Retain audit events 365 days using expiresAt. Query existing AUDIT GSI1 for Administrator history, default 25/maximum 50 evaluated events, descending and paginated; never Scan. Expired events are hidden even before TTL deletion. New writer records must include the index keys. Do not backfill existing data without approval.

Browser telemetry is untrusted and limited to PAGE_VIEW for exact implemented routes, with empty metadata, a 2 KiB body limit and 16 KiB total gateway-envelope limit. No tab/action catalog is approved yet. Reject browser identity, timestamps, extra metadata, arbitrary routes, search text, duplicate keys and business/security/administration event types. Navigation delivery may be non-blocking; business operations and their audit writes must fail closed. Store only safe allowlisted metadata/status/count/hash/reference fields as future backend schemas are approved; never raw uploads, complete outputs, credentials, codes or secrets.

See ../m2-api-security-review.md for exact route allowlist, schema, privacy boundaries and current limitations. The backend routes and authenticated M2 frontend are deployed; Administrator behavior has server-correlated localhost evidence and the owner reported PASS for the deployed browser flow. Assistant Manager live verification was skipped because no account exists.
