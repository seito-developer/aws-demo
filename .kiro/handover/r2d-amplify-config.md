# R2d hand-over (tasks 5.1-5.3)

## Changed
- `amplify.jsonc`: added `backend.auth` per design (appName, emailAndPassword, emailVerification.expiresIn 600, session 86400/31536000, plugins.twoFactor + otp; no magicLink/emailOtp; no trustedOrigins key, comment explains). `deploy.install` = `pnpm install --frozen-lockfile`, `deploy.build` = `pnpm dlx @aws-amplifygen3/adapter-nextjs`, `output_directory` = `.amplify`.
- `lib/config.ts` (new): `loadConfig(env = process.env)` returns OPENAI_API_KEY, TICKET_SEAL_KEY, OPENAI_MODEL (default `gpt-6-luna`), SYSTEM_PROMPT (design default text), AMPLIFY_BACKEND_URL, AMPLIFY_BACKEND_PUBLISHABLE_KEY. Throws on missing required values. Throws if `window` exists. No `server-only` import (package not installed).
- `README.md`: only the "Secrets" section filled (`aws amplifygen3 var set ... --secret` for both secrets, `.secrets/` note).
- `tests/amplifyConfig.test.ts` (new): 7 tests (auth keys, no passwordless plugins, session, no `*`, pnpm/output dir, no Lambda@Edge/StackSets/cross-Region text in amplify.jsonc and migrations, loadConfig).

## Key names: verified
All auth keys verified against the AWS docs "Auth configuration" page (https://docs.aws.amazon.com/amplify/latest/userguide/backend-auth-config.html) and "User sessions": emailAndPassword.*, emailVerification.expiresIn (300-86400), session.expiresIn/updateAge (updateAge up to 31536000), plugins.twoFactor.enabled, plugins.twoFactor.otp.enabled, trustedOrigins (`"*"` refused). Unverified keys: none. Not run: `aws amplifygen3 local run` (would validate the block; not in my scope).
- Open: whether `updateAge` > `expiresIn` stops extension is still design unknown 1 (task 12.2).

## Deploy commands
- output_directory `.amplify`: from `aws amplifygen3 create --help` and the config docs (Next.js adapter output).
- Docs example build is `npx @aws-amplifygen3/adapter-nextjs`; I used `pnpm dlx` for the same package. Unverified: that the Amplify build image has pnpm (may need corepack). The adapter package is not in package.json (I may not add dependencies).

## OPENAI_MODEL
Default `gpt-6-luna`. Source: https://developers.openai.com/api/docs/models (names Luna for cost-sensitive, high-volume use). Earlier session measured it fast (avg 7.1s). Unverified: that the page lists it as a Chat Completions model (page says models are available via the Responses API and SDKs). Check in task 6.7; override with `OPENAI_MODEL`.

## Tests
`pnpm vitest run tests/amplifyConfig.test.ts`: 7 passed. `pnpm typecheck`: passed.
No git, deploy, cloud or pnpm install run. No secret values written.
