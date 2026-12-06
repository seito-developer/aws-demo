# R5b hand-over: Auth UI, Settings UI, access log (tasks 10.4, 10.7, 11.2, auth/settings part of 10.9)

## Files
- `lib/authApi.ts`: browser fetch helper, only `/api/auth/*` (`createAuthApi`, `errorCode`, `errorMessage`, `numberField`). Network failure = status 0.
- `lib/accessLog.ts` (11.2; the task text says `access-log.ts`, the brief says `accessLog.ts`, I used the brief): `formatAccessLog`, `recordAccess`, `stdoutAccessSink`. One JSON line: `time, method, path, status, requestId`. Path has no query or fragment.
- Wiring (only these edits): `lib/protectedRoute.ts` (optional `deps.accessLog`, set to stdout in `defaultProtectedDeps`; body split into inner `run`, logic unchanged), `app/api/auth/_shared.ts` (optional `AuthRouteDeps.accessLog`; `route(handler, getDeps = getAuthRouteDeps)` now fixes one request id per request and writes the access line, also for the 500 path).
- `components/auth/`: `AuthPanel` (whole page body, state `sign_in|sign_up|code`), `SignUpForm`, `SignInForm`, `VerificationCodeForm`, `ExpiredLinkNotice`, `AuthMessage`, `authActions.ts` (pure decisions), `styles.ts`.
- `components/settings/`: `AccountInfo`, `SignOutButton`, `ChangePasswordForm`, `settingsActions.ts`.
- `app/(public)/login/page.tsx` (+ `authState.ts`), `app/(app)/settings/page.tsx`.
- Tests: `tests/accessLog.test.ts` (4), `tests/ui-auth/{authActions,settingsActions,render,layout}.test.ts` + `helpers.ts`.

## Screens and states
- `/login`: server component. Signed in AND second step done -> `redirect("/chat")` via `decideRoute`. Backend error while checking -> shows the form.
  - `?verified=1`: "メールアドレスの確認が完了しました。サインインしてください。" (8.2).
  - `?error=...` (any, without `verified`): expired-link notice + e-mail field + "確認メールを再送" -> `/api/auth/verification-email` (8.3).
  - Sign-in/sign-up toggle. Sign-up: `validateSignUp` first (8-char text, 8.6); success shows only the `publicNotice("sign_up")` text (8.5).
  - Sign-in: 200 `step:code` -> code form; 401 / 429 locked / 429 rate_limited (+ wait seconds) / 403 EMAIL_NOT_VERIFIED show the server text (8.4, 8.17, 8.23).
  - Code form: text input, "3分" note from `VERIFICATION_CODE_TTL_SECONDS`, resend button disabled with "あと N秒" until `resendAvailableAt`; 429 `resend_too_soon` sets the deadline from `remainingSeconds` (8.16). Errors via `mapSecondStepError`: wrong code / expired (stay, resend offered), 5 wrong codes / ticket gone (401) / unknown (back to sign-in with the notice), locked 429 (stay, no resend, wait seconds). Success -> `window.location.assign("/chat")` (full navigation).
  - Password and code state are cleared after every submit.
- `/settings`: server component reads the e-mail with `createServerAuth(...).getSession()` (same call as `protectedRoute`); no session -> `redirect("/login")`. Shows `AccountInfo`, `SignOutButton` (calls `sign-out`, then `window.location.assign("/login")`, which drops all client state; stays only if the server is unreachable), `ChangePasswordForm` (two `type="password"`, `validatePasswordChange`, messages for short / empty / wrong current / success; both values cleared after every submit).
- `app/(app)/layout.tsx` was not created by me. The page renders its own `<main>`; if the layout also wraps content in `<main>`, change one of them.

## Results
- `pnpm vitest run tests/ui-auth tests/accessLog.test.ts tests/api tests/auth`: 10 files, 99 tests pass.
- `pnpm typecheck`: exit 0.
- Access-log test: calls `protectedRoute` (200, 401, 500) and `route()` (200, thrown handler, 401) with a password, code, token in the query, cookie, ticket, Set-Cookie, Authorization and body text, then checks no line contains any of them and each line has exactly the five keys.

## Unverified
- No browser, no `next dev`/`next build` was run. Pages, `"use client"` boundaries, `next/headers` `cookies()` use and `searchParams` as a Promise (Next 16) are checked only by `tsc`.
- 360px/1920px: static test over `components/auth/styles.ts` (fluid width 100%, max-width 480, border-box, min-width 0, wrapping rows, `overflow-wrap`). No pixel check. The Settings and Auth pages use only these styles. R5a's chat pages are not covered.
- Clicks, typing, timers: `renderToString` renders initial states only. The countdown (`setInterval`), form submit handlers and the sign-out navigation are tested through the pure functions in `authActions.ts` / `settingsActions.ts`, not through DOM events.
- The expired-link redirect target is unknown (spec unknown 6). I treat any `error` query param on `/login` as expired. Check the real param on `local run`.
- `resendAvailableAt` is the server's epoch ms; a browser clock off by seconds shows a wrong countdown (the server still enforces 60 s).
- Error code names come from R4b (provisional): `invalid_credentials`, `locked`, `rate_limited`, `EMAIL_NOT_VERIFIED`, `resend_too_soon`, `ticket_invalid`, `current_password_incorrect`, platform codes via `mapSecondStepError`.
- Access log: `route()` gives one request id per request (it replaced the per-call `crypto.randomUUID()` in deps for that request). Pages and the (app) layout/middleware are not logged (R5a's area); only protected API routes and `/api/auth/*`. Sink is `console.log` (stdout); whether Amplify hosting keeps stdout is unverified.
- `components/` is not in `tsconfig.json` `include`; it is typechecked only through imports from `app/` and `tests/`. Add `components` there if unimported files are wanted checked.
- Not done: Chat_Page parts of 10.9 (R5a). No git, install, network or cloud commands.
