# Security Policy

## Sensitive Information

The following information must never be committed to this repository:

- AWS access keys or secret access keys
- AWS root-user information
- GitHub tokens or recovery codes
- Passwords, MFA codes, or session tokens
- API credentials
- `.env` files containing secrets
- Real research files
- Confidential company information
- Personal or customer information

## AWS Authentication

Human access must use IAM Identity Center with MFA and temporary credentials.

GitHub Actions must use OpenID Connect to assume a restricted AWS deployment
role. Long-lived AWS credentials must not be stored in GitHub.

## Application Data

Uploaded research files will be stored in private Amazon S3 buckets with public
access blocked. Browser uploads will use short-lived presigned URLs.

Application users must be authenticated and authorized before accessing project
data or generated outputs.

## Development Data

Only synthetic or explicitly approved sample data may be used for development
and automated tests.

## Reporting Security Issues

Do not open a public GitHub issue containing security-sensitive information.
Report suspected vulnerabilities privately to the repository owner.

## Authenticated API foundation

See [M2 security review](docs/m2-api-security-review.md) for locally implemented JWT/profile authorization, audit privacy/retention, least-privilege resource definitions, residual risks and the required deployment approval gate. This does not change existing human-access or secret-handling policies.
