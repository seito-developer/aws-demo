# R2b core B hand-over (tasks 2.15-2.31)

Files are in `packages/core/`. I did not touch `src/types.ts` or `src/index.ts`. Task 2.32 must re-export everything below.

## Source files and exports
- `src/authValidation.ts`
  - `validateSignUp(email: string, password: string): SignUpValidation`
  - `validatePasswordChange(input: {current: string; next: string}): PasswordChangeValidation`
  - Types `SignUpReason`, `PasswordChangeReason`, `SignUpValidation`, `PasswordChangeValidation`. Constant `MIN_PASSWORD_LENGTH = 8`.
- `src/authConstants.ts`: `VERIFICATION_CODE_TTL_SECONDS=180`, `VERIFICATION_LINK_TTL_SECONDS=600`, `SECOND_STEP_MAX_WRONG_CODES=5`, `RESEND_COOLDOWN_MS=60000`.
- `src/resend.ts`: `evaluateResend(lastSentAtMs: number | undefined, nowMs: number, cooldownMs?: number): ResendDecision`. Type `ResendDecision`.
- `src/authErrors.ts`
  - `mapAuthError(code: string): {message: string}`
  - `mapSecondStepError(code: string): SecondStepErrorView` (`{message, restartSignIn, canResend}`)
  - `CREDENTIAL_FAILURE_CODES: readonly string[]`, `CREDENTIAL_FAILURE_MESSAGE`.
- `src/logFormat.ts`: `formatErrorLog(input: {occurredAt; errorType; requestId; context?}): string` (JSON string).
- `src/enterKey.ts`: `decideEnterKey(e: {key; shiftKey; isComposing}): EnterKeyAction`.
- `src/routeGuard.ts`: `decideRoute(pathname: string, auth: AuthState): RouteDecision`. Types `AuthState`, `RouteDecision`.
- `src/ticket.ts`
  - `sealTicket(payload: TicketPayload, key: Uint8Array, nowMs: number, ttlMs: number, randomIv: () => Uint8Array): string`
  - `openTicket(token: string, key: Uint8Array, nowMs: number): OpenTicketResult`
  - Types `TicketPayload`, `OpenTicketResult`.
- `src/publicNotice.ts`: `publicNotice(kind: PublicNoticeKind, registered: boolean): {status: 200; message: string}`. Type `PublicNoticeKind`.

## Tests (all in `packages/core/test/`)
`authValidation.test.ts` (2.16, 2.17: P15, P21), `resend.test.ts` (2.19: P19 + boundaries 59999/60000/60001/undefined + constants), `authErrors.test.ts` (2.21: P16; 2.22 unit), `logFormat.test.ts` (2.24: P11), `enterKey.test.ts` (2.25: P14), `routeGuard.test.ts` (2.27: P18), `ticket.test.ts` (2.29: P20), `publicNotice.test.ts` (2.31: P22). Each property test has the `Feature: ai-chatbot, Property {n}: ...` comment and numRuns >= 100.

## Commands and results (run, not assumed)
- `pnpm --filter @app/core exec vitest run test/<file>.test.ts` for the 8 files: all 8 files, 23 tests pass.
- `pnpm --filter @app/core typecheck`: clean (exit 0), including the other worker's files present at that time.

## Unclear points and my choices
- **Error code names (2.20, spec unknown 6): UNVERIFIED.** I used the names the task lists for `mapSecondStepError`. For `mapAuthError` I assumed credential codes `INVALID_EMAIL_OR_PASSWORD`, `USER_NOT_FOUND`, `INVALID_PASSWORD`, `CREDENTIAL_ACCOUNT_NOT_FOUND` (same message) and `LOCKED` (lock message). Any other code gets a separate generic message, not the credential one. Fix the list after `local run` (task 12.1).
- `mapSecondStepError` unknown code: `restartSignIn: true`, `canResend: false`. `ACCOUNT_TEMPORARILY_LOCKED`: both false (task text only fixes the other four). It ignores `retryAfter`.
- `decideRoute`: query string and `#hash` are stripped before comparing, so `/login?verified=1` is `/login`. `/login/`, `/loginx`, `/Login` are NOT `/login`. Authenticated `/` redirects to `/chat` (task text), which is an exception to "otherwise render" in P18.
- `validateSignUp` email check is a simple regex (`local@domain.tld`, no spaces); the password length counts Unicode code points. Marked `shortcut:` in the code.
- `formatErrorLog`: output is a JSON string. Sensitive keys are matched case-insensitively with non-alphanumerics ignored (`api_key` = `apikey`), exact match not substring, and removed recursively in nested objects/arrays. Only the key list in the task is removed.
- Ticket format: `base64url(iv12 | tag16 | ciphertext)` of JSON `{p, iat, exp}`. `exp = nowMs + ttlMs`; valid while `nowMs <= exp`. Non-canonical base64url, wrong key length, bad auth tag: `invalid`. `sealTicket` throws on a key that is not 32 bytes or an IV that is not 12 bytes. The decrypted payload shape is not re-validated (it is authenticated).
- `publicNotice` message texts are my own Japanese wording; the status is always 200.

## Not done / not checked
- Did not run other workers' tests or the full `pnpm test`. No git, install, or cloud commands used.
