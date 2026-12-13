# Security policy

Security fixes target the current `main` branch. Deployments should follow updates to application code, runtime images and dependency lockfiles.

## Report a vulnerability

Use **Security → Advisories → Report a vulnerability** on the GitHub repository when private reporting is available. Otherwise, ask the maintainer for a private contact channel in a public issue without disclosing technical details. Wait for a private channel before sharing sensitive information.

Include the affected commit, impact, deployment mode and a minimal reproduction using synthetic data. Remove credentials, cookies, imported source and identifying information. Please coordinate disclosure with the maintainer.

## Protect a deployment

- Keep demo login disabled outside local development. Require HTTPS and restrict PostgreSQL, Redis, Chroma and FastAPI to private networks.
- Keep credentials in a secret manager or an untracked environment file. Avoid printing resolved Compose configuration in logs.
- Review which files may be sent to an external AI provider before enabling Gemini. Treat generated code as untrusted and review it before use.
- If a credential is disclosed, revoke it immediately, rotate dependent credentials and review access logs. Deleting a file does not remove its earlier Git revisions.
