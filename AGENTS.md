# BuzzHub operating instructions

## Scope and workflow

- Work milestone by milestone; keep changes narrowly scoped. Read `docs/implementation-plan.md` and `docs/project-status.md` before starting.
- Inspect existing code, applicable documentation, Git status and diffs before modifying files. Preserve user changes; never discard unrelated work.
- The user authorizes autonomous local development anywhere inside `C:\Users\rchavan\source\buzzhub-web`. Create, edit, move, refactor or remove project files when needed; add or update justified dependencies; update tests and documentation; and start or stop verified BuzzHub local processes without repeated approval.
- Repository inspection, npm/Python/pytest commands, type checking, builds, linting, local browser verification, CDK synthesis, read-only CDK diff, read-only Git commands and read-only AWS describe/get/list/scan/query/log operations need no additional confirmation. Use `cdk diff --no-change-set` to avoid creating AWS change sets.
- Repair local test, build, lint and synthesis failures automatically within the authorized scope. Never weaken tests merely to make them pass. Approval boundaries below still apply; report failures requiring work outside scope.
- Update `docs/project-status.md` after every completed milestone. Report changed files, validation results, security or cost impact, remaining risks and the next milestone. Distinguish implemented, tested and deployed evidence.
- Continue through routine local implementation without pausing. Stop when a required business rule is genuinely unknown and guessing would affect results, credentials or authentication secrets would need exposure, an unexpected destructive action could affect files outside this repository, a deployment includes an unreviewed replacement/removal/IAM expansion/new paid service, or existing user work would need to be discarded.

## Approval boundaries

Use only two normal approval checkpoints:

1. **AWS write/deployment approval.** Obtain one consolidated approval before CDK deploy/bootstrap/destroy, CloudFormation mutations, S3 upload/sync/delete, CloudFront invalidation, Cognito user/group/MFA/configuration changes, DynamoDB writes/deletes, Lambda/API Gateway/IAM/CloudWatch/retention mutations or any other AWS create/update/delete. Read-only AWS verification does not need approval. Stop if SSO login is required. An approval remains valid for its reviewed scope; do not ask again unless that scope changes.
2. **Git publication approval.** After implementation, validation and any approved deployment are complete, obtain one consolidated approval covering Git staging, commit and push. Until then keep all changes unstaged.

Prepare locally reviewable proposals and validation evidence before these checkpoints. Scripts do not bypass them: `scripts/deploy-frontend.ps1` performs uploads, deletions and invalidation; `scripts/promote-admin.ps1` changes Cognito groups and DynamoDB data. Never use the AWS root user. Follow `SECURITY.md`: human access uses IAM Identity Center with MFA; future GitHub AWS access uses restricted OIDC roles. Never use destructive Git reset or checkout operations.

## Secrets and data

Never store, print, stage or commit AWS credentials, access tokens, passwords, OTPs, recovery codes, `.env.local`, private keys or secrets. Do not inspect secret-bearing local configuration or dump environments, sessions or authentication payloads. Describe configuration by variable names only. Authenticator setup material must remain confined to the necessary runtime user interaction; never persist it in repository files, artifacts or logs.

Use synthetic or explicitly approved fixtures only. Never commit real research files, confidential business data or personal information. Respect existing ignore rules.

## Product and architecture constraints

- Optimize for up to 25 initial users, fewer than 50 files per month, files up to 10 MB, AWS `ap-south-1`, low idle cost and desktop/laptop use.
- Maintain yellow, black, white and grey styling, light/dark themes, subtle transitions, accessible controls, keyboard support and reduced-motion behavior. Keep the UI simple for non-technical research users.
- Preserve private S3 plus CloudFront hosting, Cognito authentication, DynamoDB on-demand billing and serverless processing.
- Enforce team-scoped project access in the backend on every protected request; Administrators may access all projects. Never treat frontend guards or browser-supplied team IDs as authorization.
- Preserve one-year audit retention. Operational log retention is separate. Do not silently change retention or resource removal policies.
- Preserve confirmed requirements in `docs/requirements/`. Record contradictions and unresolved decisions rather than treating existing implementation as authority to change business rules.

## Validation references

From `frontend/`: `npm test` (isolated MFA service tests on Node 24 with experimental module mocks), `npm run lint`, `npm run build` (includes TypeScript checking), and `npm run dev` for manual checks. Browser interaction coverage remains to be established.

From `infrastructure/`, with the existing environment activated: `python -m pytest tests/unit -q` and `cdk synth --quiet`. A read-only comparison, when an existing AWS session is available: `cdk diff --no-change-set --profile buzzhub-admin`. Verify the target region is `ap-south-1`; `app.py` allows environment overrides.

From the repository root: `git diff --check`, `git status --short`, and `git diff`. Untracked documents require direct content review because ordinary Git diff does not include them.
