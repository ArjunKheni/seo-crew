# Security

## Reporting

Please report vulnerabilities privately through this repository's **Security → Report a vulnerability**. Do not open a public issue.

## What protects you

- **No action tools for models.** Agents receive role-filtered data and return a schema-checked answer. Web pages, search queries and drafts are marked as untrusted data.
- **Minimal model environment.** A model session gets only `PATH`, a temporary home and the model key. The site build gets no keys.
- **Signed approvals.** Publishing needs a QA pass and an Ed25519 signature bound to one revision, URL and expiry. Used once.
- **Read-only site and Google access.** Only configured https hosts are fetched.
- **Private dashboards.** Local only with a token, or a private repository that is re-checked before every write.
- **Escaped output.** Draft text cannot become HTML or Markdown on your site or dashboard.
- **Redacted logs.** By pattern; a safety net, not a guarantee.

## What you must protect

- Anyone who can edit the config or database on the agent host can disrupt the system or add an approver.
- A dashboard or autopilot key on the host can publish. Keep keys outside the project, mode 600.
- `.env`, service-account files and `config/config.local.json` are ignored by git. Check before you commit.
- Never make your dashboard repository public.
- Pattern checks reduce prompt-injection and false-claim risk; they cannot remove it. Read what you publish.

No security audit has been performed.
