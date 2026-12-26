# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in this project, please help me resolve it by following these steps:

1. **Contact Me**: Send an email to [harmanpreetsingh@programmer.net](mailto:harmanpreetsingh@programmer.net). Include the following details:
   - Description of the vulnerability.
   - Steps to reproduce the issue.
   - Potential impact of the vulnerability.

2. **Do Not Disclose Publicly**: Please do not publicly disclose the vulnerability until I have had a chance to investigate and address it.

3. **Provide Detailed Information**: Ensure your report includes enough information for me to reproduce and understand the issue.

## Response Process

1. **Acknowledgment**: I will acknowledge receipt of your report within 48 hours and provide a tentative timeline for a fix.

2. **Investigation**: I will investigate the vulnerability and determine its impact.

3. **Mitigation**: I will work on a fix and notify you once the issue has been resolved.

4. **Public Disclosure**: After the issue has been fixed, I may publicly disclose the details of the vulnerability and credit you, unless you prefer to remain anonymous.

## Security Measures

The full security model is documented in the [Security Model](./README.md#security-model) section of the README. Current highlights:

- The browser never calls the API directly; the Next.js server authenticates with a shared `API_SECRET` and the customer's httpOnly session token. Sessions are revocable via `token_version`.
- Admin and support roles are re-checked against the database on every request and every admin write is audited. Support access is section-limited and can be paused.
- Two-step sign-in (TOTP) with encrypted secrets and single-use recovery codes.
- Bot protection on public forms, per-IP and per-account rate limits (shared through Redis when configured), and configuration checks that refuse weak secrets in production.
- API keys are hashed, scoped and optionally expiring; outbound webhooks are HMAC-SHA256 signed and block loopback/private addresses.
- Stripe webhooks are signature-verified and replay-safe; order risk scoring can hold suspicious orders for review.
- Nonce-based Content-Security-Policy and security headers; admin/account pages are `no-store` and `noindex`.
- Backup service with dump verification, off-host copy command and failure alerts; error alerting webhook; `/health`, `/ready` and token-protected `/metrics`.

To report a vulnerability, follow the process above rather than opening a public issue.

## Responsible Disclosure

I encourage responsible disclosure of security vulnerabilities. By following these guidelines, you help ensure the security and integrity of this project.

Thank you for helping to keep this project secure!

## Contact

For any questions regarding the security policy, please contact me at [harmanpreetsingh@programmer.net](mailto:harmanpreetsingh@programmer.net).
