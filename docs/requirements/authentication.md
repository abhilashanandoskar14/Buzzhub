# BuzzHub Authentication and Authorization Requirements

## 1. Purpose

This document defines the authentication, registration, session, role and access-control requirements for BuzzHub.

Registration, email verification, password sign-in, password recovery and session loading are connected to Amazon Cognito. Optional authenticator MFA, the authenticated API backend, the M2 frontend and the demonstration website structure are deployed; see `../project-status.md` for validation and deployment evidence.

## 2. Authentication Service

BuzzHub will use Amazon Cognito User Pools for:

- User registration
- Email verification
- Email and password sign-in
- Password recovery
- Password reset
- Authenticator-app multi-factor authentication
- Session and token management

Authentication and authorization must be enforced by AWS services and the backend. Frontend validation alone must never grant access.

## 3. Registration

### 3.1 Registration method

Users from the approved company email domain may self-register.

Approved domains:

- `@forbesadvisor.com`
- `@marketplace.co`

The email-domain restriction must be validated by the backend during Cognito registration. Client-side validation is included only to provide immediate feedback.

### 3.2 Registration fields

The registration form must collect:

- Full name
- Work email address
- Team
- Password
- Password confirmation
- Acceptance of the terms and privacy notice

### 3.3 Initial teams

The initial active teams are:

- Finserv
- SMB
- Education
- Home
- Health

Legal remains stored but inactive and must not appear in registration.

The registration form must display only active teams.

Administrators can create, rename and deactivate teams later. Deactivated teams must not be available for new registrations.

### 3.4 Default role

Every successfully verified self-registered user receives the following role by default:

- Assistant Manager

Users must not be allowed to select their own role during registration.

### 3.5 Email verification

New users must verify their work email address before receiving application access.

After successful email verification, an Assistant Manager receives immediate access to projects belonging to the team selected during registration.

## 4. Password Policy

Passwords must contain:

- At least 12 characters
- At least one uppercase letter
- At least one lowercase letter
- At least one number
- At least one special character

Passwords must never be stored in the BuzzHub application database or source code. Amazon Cognito will securely manage password storage and verification.

## 5. Multi-Factor Authentication

Multi-factor authentication is optional for all users in the first release.

Supported MFA method:

- Authenticator application using time-based one-time passwords

SMS-based MFA will not be enabled initially.

Users may voluntarily enroll and verify a TOTP authenticator from Settings using QR or manual setup key. BuzzHub provides no self-service MFA replacement/removal controls, forms, routes or service functions, and collects no password for MFA management. Users who lose or replace their device must contact an Administrator. Recovery is a documented, separately approved AWS CLI procedure. This first-release policy supersedes the password-plus-current-code self-service requirement.

Recovery codes, secrets and QR-code setup information must never be written to application logs.

## 6. Session Management

The intended maximum sign-in session is one working day:

- Maximum session duration: 8 hours

The final Cognito configuration should use short-lived access and ID tokens with a refresh-token configuration that does not keep a user signed in beyond the approved eight-hour session.

Users must be redirected to the sign-in screen after their session expires.

Signing out must clear the local authenticated session and invalidate or revoke applicable tokens.

Authentication tokens must not be stored in plain browser local storage when a safer supported storage mechanism is available.

## 7. Roles

BuzzHub will initially support two roles.

### 7.1 Administrator

Administrators have full platform control and access to all projects.

Administrators can:

- Access projects belonging to every team
- Create, rename and deactivate teams
- View and manage users
- Change a user’s team
- Change permitted user roles
- Access administrative settings
- Perform all project and analysis activities
- Access platform-wide analytics
- Access master data management
- Review security and operational information made available in the application

### 7.2 Assistant Manager

Assistant Managers can perform project work for their assigned team.

Assistant Managers can:

- Create analyses
- Upload permitted research files
- Access projects belonging to their assigned team
- Access their team’s project history
- Use the AI Output Converter
- Perform confidence reviews
- Use the Accuracy Score KPI calculator
- View permitted analytics
- Access help and guides
- Manage their personal settings

Assistant Managers cannot:

- Access projects belonging to another team
- Manage users
- Create, rename or deactivate teams
- Change roles
- Change their own team assignment
- Access administrator-only settings

## 8. Team Assignment

Users select an active team during registration.

After registration:

- Only an Administrator can change a user’s team.
- Assistant Managers receive access only to projects belonging to their assigned team.
- Administrators receive access to all projects regardless of team.
- Team access must be checked by the backend for every protected project operation.

Changing a user’s team must not change or remove historical project ownership records.

## 9. First Administrator

The first Administrator account will be established as follows:

1. The user registers normally using an approved work email.
2. The user verifies the email address.
3. The user initially receives the Assistant Manager role.
4. The user is securely promoted to Administrator using the AWS CLI.
5. The promotion is verified before administrative access is used.

The first Administrator must never be created using hard-coded credentials.

## 10. Authentication Flows

### 10.1 Registration flow

1. User opens the registration page.
2. User enters full name, approved work email, team and password.
3. The frontend validates the form.
4. Cognito and backend validation confirm the email domain.
5. Cognito sends an email verification code.
6. User submits the verification code.
7. The default Assistant Manager role and selected team are assigned.
8. User signs in and receives team-level project access.

### 10.2 Sign-in flow

1. User enters their email address and password.
2. Cognito validates the credentials.
3. If MFA is enabled for the user, Cognito requests an authenticator code.
4. BuzzHub obtains the authenticated session.
5. The backend determines the user’s role and team access.
6. User is redirected to the BuzzHub Home page.

### 10.3 Forgotten-password flow

1. User enters their registered work email.
2. Cognito sends a password-reset code.
3. User provides the code and a compliant new password.
4. Cognito updates the password.
5. User returns to the sign-in page.

The interface must not reveal whether an unverified email address exists in the user directory.

## 11. Authorization Enforcement

Authorization must be enforced in the backend and not only by hiding interface elements.

Every protected API request must validate:

- The user has a valid Cognito token.
- The token has not expired.
- The user account is active.
- The requested action is allowed for the user’s role.
- The requested project belongs to the user’s team, unless the user is an Administrator.

Administrator-only routes must reject requests from Assistant Managers even if someone manually enters the API endpoint or application URL.

## 12. Planned Cognito Attributes and Groups

The implementation may use Cognito attributes such as:

- `name`
- `email`
- `custom:team_id`

Planned Cognito groups:

- `Administrators`
- `AssistantManagers`

The backend database will remain the authoritative source for application teams, team status and project-to-team relationships.

## 13. User Administration

Administrators must be able to:

- Search and view registered users
- View account status
- View email verification status
- View assigned team
- View assigned role
- Change a user’s team
- Promote or demote permitted users
- Disable access
- Re-enable access where permitted

Important administrative changes should be recorded in an audit log.

## 14. Security Requirements

- AWS root credentials must never be used by the application.
- The AWS root user must not have access keys.
- Root-user MFA must remain enabled.
- AWS credentials, access keys, tokens and secrets must never be committed to GitHub.
- Local environment files containing secrets must remain excluded through `.gitignore`.
- Production traffic must use HTTPS.
- Files and application data must remain private by default.
- Authentication failures must not expose sensitive account information.
- Security-sensitive actions should be logged without recording passwords, tokens, MFA secrets or verification codes.
- Backend APIs must validate all authorization rules independently of the frontend.
- The least-privilege principle must be used for all AWS IAM roles.

## 15. Current Frontend Status

Core Cognito registration, email verification/resend, SRP sign-in, password
recovery/reset, session loading, logout and frontend route guards are implemented.
Backend project authorization and business modules remain future work.

The M1 MFA frontend, M2A backend and M2 authenticated frontend are deployed. The Administrator sign-in challenge and deployed M2 browser flow are owner-confirmed. After authentication/restoration the frontend loads GET /app/me and uses that response as its sole profile and role authority. Server validation failure clears access, including Administrator navigation; no browser-cached group/role fallback is permitted. Unavailable, unauthorized and inactive states show safe messages with retry/sign-out controls. Administrator M2 localhost behavior is correlated with server logs/audit evidence; Assistant Manager live behavior remains untested because no account exists.

MFA stays optional. Settings enrollment offers a browser-local QR and visible manual key; valid code verification precedes TOTP preference. No self-service removal/replacement or MFA-management password collection. Administrator recovery requires separate approval. The accepted direct-API limitation and SDK challenge-storage limitation remain documented in ../mfa-security-review.md. M2 does not implement reliable one-year MFA mutation events.

See ../project-status.md for deployment/validation evidence and ../m2-api-security-review.md for the authenticated API contract and remaining release gates. Assistant Manager live verification remains a pre-production gap. Frontend deployment and Git publication require separate approval.
