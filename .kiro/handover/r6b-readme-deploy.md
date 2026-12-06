# R6b hand-over (tasks 13.1, 13.2)

## Files
- `scripts/deploy-preview.sh` (new, not run): `set -euo pipefail`; `pnpm exec next build`; `pnpm check:migrations`; `pnpm check:bundle`; `aws amplifygen3 deploy --env preview`. No `--yes`, no production.
- `package.json`: added only `"deploy:preview": "bash scripts/deploy-preview.sh"`. There is no `build` script, so the script calls `next build` directly.
- `README.md`: new "Deploy to preview"; filled "Region and spend limit" and "Release: SES and Japanese email templates". Prerequisites and Secrets untouched.
- `tests/deployScript.test.ts` (new, static, 13 tests).

## Commands run and results
- `pnpm vitest run tests/deployScript.test.ts`: 13 passed.
- `pnpm typecheck`: passed.
- Read-only help: `aws amplifygen3 --help`, `deploy --help`, `templates --help`, `templates scaffold --help`, `templates validate --help`.
- Not run: the deploy script, any cloud command, git, install.

## Verified from --help
- `deploy --env <name>` (default preview). `templates scaffold` writes `email-templates/<flow>.html`; locale files are `<flow>.<locale>.html` (`ja` valid). `templates validate` exists. Templates apply only when `backend.auth.platform.customEmail.smtp` is set; local needs a real TLS SMTP server, not Mailpit.

## Unverified
- Field names inside `customEmail.smtp` and how a secret is referenced there (README says so; no values written).
- `check:migrations` may need Docker; `next build` env vars; Region/plan availability (open item 4).
