# BuzzHub Frontend

BuzzHub is a research workflow, data-quality and analytics web application.

The current local MFA-management candidate replaces demonstration User Administration targets with the protected service, adds Administrator password-plus-current-TOTP step-up, other-user reset/recovery routing, and Administrator own-authenticator replacement. It remains undeployed: the UI reports the backend as unavailable rather than simulating success. Normal sign-in remains SRP. Passwords, TOTP codes, operation sessions, setup secrets and QR contents must never enter browser persistence or logs.

## Technology

- React
- TypeScript
- Vite
- React Router
- Lucide icons
- Custom light and dark themes

## Local Development

Install dependencies:

```powershell
npm install
```

Start the development server:

```powershell
npm run dev
```

Create a production build:

```powershell
npm run build
```

## Launch Animation Preview

Start the development server and open:

```text
http://localhost:5173/?launch=1
```

The `launch=1` parameter forces the launch animation to replay.

## Current Features

- Animated beehive launch sequence
- Queen Bee reveal
- Forbes Marketplace attribution
- Light and dark themes
- Collapsible navigation
- Animated page transitions and tab selection
- Ten functional application routes with role-aware navigation
- Approved in-memory Primary-versus-QA New Analysis workflow with discovered Matrix columns and notes, stable ID/subfield matching, validated-QA eligibility, filter-scoped bulk researcher tags/reporting, shared filters, restored company/product/metric views, flag and side-by-side defect views, and full/filtered Excel exports
- Current-session Accuracy results on Analytics; demonstration fallback when no calculation exists
- Browser-local AI Output Converter with structure detection, explicit mapping, validation, duplicate review, dynamic Metric preview and Excel export
- Working browser-local Confidence Score 1.0.0 and Confidence Review workflow; demonstration Home, Projects, Master Data and User Administration workflows
- Real server-validated profile, optional authenticator MFA and theme settings
- Route-level code splitting and a replaceable typed demonstration-data service

Cognito authentication, the public active-team API, M2 protected profile/audit integration, the first-release website structure, Accuracy Score 1.0.0, AI Output Converter 1.0.0 and Confidence Score and Review 1.0.0 are deployed. Optional authenticator MFA follows the enrollment-only, Administrator-recovery policy. Confidence infrastructure, unauthenticated behavior, private signed-in persistence/correction/idempotency, and Administrator team isolation are verified. Other business records remain deterministic demonstrations. Assistant Manager own-team/forged-team live verification remains pending because no approved account exists. See `../docs/project-status.md` for evidence and remaining work.

The enhanced New Analysis UI passed owner-reported private local browser acceptance (`NEW-ANALYSIS-LOCAL-PASS`) and private Administrator researcher-tag acceptance (`RESEARCHER-TAGS-ADMIN-PASS`) on 2026-10-11 and is published at the site below. Uploaded workbook content stays in memory; only researcher ID, name and selected tags use the deployed protected team-scoped persistence API. Backend infrastructure, unauthenticated rejection and Administrator persistence/revision/team-isolation behavior are verified. Build/S3 parity, invalidation, direct routing, assets, caching and security headers are verified; private authenticated published-site acceptance and Assistant Manager live authorization remain pending. Durable Projects/Runs, uploaded-file storage and history remain separate M2B/M4 work.

The owner-confirmed deployed website is https://d2cd2oc9mvzuli.cloudfront.net.

Local MFA service tests (Node 24, no live AWS calls): `npm test`.
Lint: `npm run lint`. Build and type checking: `npm run build`.

The authenticated client reuses `VITE_PUBLIC_API_URL` (same API, no new environment variable). It uses the deployed `/app/me` endpoint and its server-validated profile exclusively. Access failures block protected routes with safe retry/sign-out messages. Navigation reports contain only allowlisted paths, never queries/search text, and do not block navigation. See `../docs/m2-api-security-review.md`.

The pure Accuracy engine lives in `src/engines/accuracy/`; parsing and Excel export remain separate services and the browser-native reader/writer packages are lazy loaded. The approved specification (legacy filename) is `../docs/requirements/accuracy-calculation-draft.md`; the data-handling/dependency review is `../docs/accuracy-security-review.md`.

Confidence Score 1.0.0 lives in `src/engines/confidence/`. It consumes normalized Converter Evidence rows, creates SHA-256 datapoint identities, applies the approved explainable component formula and keeps scoring independent of React, workbook I/O and API calls. `ConfidenceReviewPage.tsx` owns the ephemeral workbook session; `confidenceWorkbook.ts` lazy-loads the existing Excel library for the five-sheet export; `confidenceApi.ts` sends only protected review decisions and safe count telemetry. The current Analytics page identifies the latest in-memory Confidence result separately from demonstrations and future persisted summaries. See `../docs/requirements/confidence-score.md`, `../docs/confidence-security-review.md` and `../docs/confidence-api-persistence.md`.

The AI Output Converter keeps parsing, mapping, validation, duplicate resolution, matrix generation and filename rules in `src/services/aiConverterCore.ts`; lazy Excel read/write lives in `src/services/aiConverterWorkbook.ts`. It accepts `.xlsx` files up to 10 MB and creates All Data Points, Conversion Report and Legend sheets with hyperlinks and notes. Inputs and results are memory-only and are cleared on reset, route exit, refresh or sign-out. See `../docs/requirements/ai-output-converter.md` and `../docs/ai-output-converter-security-review.md`.
