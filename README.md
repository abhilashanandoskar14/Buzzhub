# BuzzHub Web

BuzzHub Web is a serverless research-quality, KPI analytics, and AI-assisted
data-review application.

The application is being developed for research teams that need to:

- Upload Primary Research and QA Research files.
- Validate and normalize research data.
- Compare matching Company, Product, and Metric records.
- Calculate accuracy and productivity KPIs.
- Convert manually uploaded AI output into an approved research structure.
- Calculate explainable AI confidence scores.
- Review previous projects and historical results.
- Explore interactive analytics and downloadable reports.

## Planned Technology

- React, TypeScript, and Vite
- Python 3.14
- AWS CDK
- Amazon CloudFront
- Amazon S3
- Amazon Cognito
- Amazon API Gateway
- AWS Lambda
- Amazon SQS
- Amazon DynamoDB
- Amazon CloudWatch
- GitHub Actions with AWS OIDC

## Repository Areas

- `frontend/` — Web interface, animation, authentication, and analytics
- `backend/` — APIs, document processing, comparison, and KPI logic
- `infrastructure/` — AWS infrastructure as code
- `docs/` — Requirements, architecture, and project decisions
- `sample-data/` — Documentation for approved synthetic test data
- `.github/workflows/` — Automated testing and deployment

## Security

Do not commit credentials, tokens, passwords, AWS keys, `.env` files, real
research files, confidential business data, or personal information.

AWS deployments will use temporary credentials through GitHub OIDC.

See `SECURITY.md` for the project security rules.

## Project Status

Foundation and architecture setup.