# R4b hand-over: auth proxy routes (tasks 8.1-8.8)

## Files
- `lib/authCookies.ts` (8.1): `ticketSetCookie/ticketClearCookie/readTicket/readCookie/ticketKeyFromSecret`, `sessionSetCookie/sessionClearCookie/findSessionCookie/liveCookies/cookieHeader/sessionCookieHeader/sessionCookieNames`.
- `app/api/auth/_shared.ts`: `AuthRouteDeps`, `getAuthRouteDeps()` (real deps, built lazily), `route()` adapter (500 + value-free log on exceptions), JSON helpers, `logError` (uses `formatErrorLog`).
- `app/api/auth/_handlers.ts`: `handleSignUp, handleVerificationEmail, handleSignIn, handleSecondStepVerify, handleSecondStepResend` (plain `(Request, deps) => Response`).
- `app/api/auth/_protectedHandlers.ts`: `handleSignOut, handlePasswordChange`.
- `app/api/auth/{sign-up,verification-email,sign-in,second-step/verify,second-step/resend}/route.ts` (POST via `route()`); `sign-out/route.ts` and `password/route.ts` wrap the handler in `protectedRoute` (lib/protectedRoute.ts, R4a).
- Tests: `tests/auth/helpers.ts`, `signInSecondStep.test.ts`, `signUpAndAccount.test.ts`.

## Routes (all POST, JSON, `cache-control: no-store`)
| Path | Request | Response |
|---|---|---|
| sign-up | `{email,password}` | 200 `{status:200,message}` (publicNotice, same for registered/unregistered; backend 4xx hidden, 5xx -> 502). 400 `{error,reasons[]}` |
| verification-email | `{email}` | 200 publicNotice (same always). 400 on bad address |
| sign-in | `{email,password}` | 200 `{step:"code",resendAvailableAt}` + `ticket` cookie (second_step or enrollment, same body). 401 `invalid_credentials` (same text for all credential codes). 429 `locked` (backend not called). 429 `rate_limited` + `retryAfter` + `Retry-After`. 403 `EMAIL_NOT_VERIFIED` (no session, mail resent). 502 `backend_error` |
| second-step/verify | `{code}` + ticket cookie | 200 `{ok:true}` + session cookie (HttpOnly, Path=/, Lax, Secure when `NODE_ENV=production`) + ticket cleared. Fail: 400 `{error:{code,message},restartSignIn,canResend}` (ticket cleared when restartSignIn); 429 for `ACCOUNT_TEMPORARILY_LOCKED`/platform 429 with `retryAfter`; 401 `ticket_invalid` (tampered/expired/missing, ticket cleared) |
| second-step/resend | ticket cookie | 200 `{status,message,resendAvailableAt}`; no ticket -> 200 `{status,message}` (publicNotice); under 60 s -> 429 `{error,remainingSeconds}` (no send); bad ticket -> 401 `ticket_invalid` |
| sign-out | session cookie | 200 `{ok:true}`, session cookies cleared (also cleared when the backend fails: 502). 401 from protectedRoute |
| password | `{currentPassword,newPassword}` | 200 `{ok,message}`; 400 `current_password_incorrect`; 400 `invalid_input` + `reasons`; 401 from protectedRoute |

## Results
- `pnpm vitest run tests/auth`: 2 files, 29 tests pass (one fast-check property, numRuns 100, Property 20 at cookie level; Properties 15-22 core tests are R2b's).
- `pnpm typecheck`: exit 0.

## Choices
- Route files only export `POST`; logic is in `_handlers.ts`/`_protectedHandlers.ts` so tests call it with a `Request` and fake deps.
- `second_step_sends` is addressed by the e-mail hash held in the ticket. `lib/secondStepSendRepository.ts` takes an email (hashes it), so resend cannot use it. `_shared.ts` has a small hash-based `SendLog` over the same table instead. Gap in lib (not edited): a `...ByHash` variant there would remove the duplicate.
- `userSecurityRepository.markEnrolled(userId)` needs a user id: taken from the verify-otp body `user.id`, else from the `sub` of `GET /auth/token` (JWT payload decoded, not verified).
- Session cookie value is `decodeURIComponent`-ed, then written with `encodeURIComponent` (standard cookie encoding). `__Secure-`/`__Host-` names are always Secure. Session cookie is found by name suffix `session_token`.
- `TICKET_SEAL_KEY` is read as base64 (README says `openssl rand -base64 32`).
- Sign-in: EMAIL_NOT_VERIFIED counts as a password success. Unknown platform codes are not counted as failures.
- Callback URL uses the request's own origin (`new URL(request.url).origin`).

## Unverified (spec unknown 6 / provisional)
- Error code names: `INVALID_PASSWORD` for a wrong current password, `PASSWORD_TOO_SHORT`, `EMAIL_NOT_VERIFIED`, and the verify-otp codes (taken from core `mapSecondStepError`/`CREDENTIAL_FAILURE_CODES`).
- That a `twoFactorRedirect` response carries a Set-Cookie with the two-factor state, and that all live cookies in it are what `verify-otp`/`send-otp` need.
- That the first-sign-in session cookie can be used server-side to `send-otp` and `verify-otp` (enrollment), and what verify-otp returns (user id, session cookie).
- That `verify-otp` for enrollment returns a body with `user.id` (fallback via `getToken` untested against a real backend).
- Whether a new code invalidates the previous one (unknown 2); whether `request.url` origin is the public origin behind the Amplify proxy; the expired verification-link destination (unknown 6).
- Nothing was run against a real backend; no network, git, install or cloud commands.

## Not checked
- Next.js build (`next build`) and route-context typing of `sign-out`/`password` beyond `tsc`. Full `pnpm test` not run.
