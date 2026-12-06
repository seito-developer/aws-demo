# R3b hand-over: server adapters (tasks 6.5-6.8)

## Files (all in /Users/horiguchimasato/Documents/develop/kiro-demo)
lib/serverAdmin.ts, lib/rateLimitRepository.ts, lib/loginAttemptRepository.ts, lib/secondStepSendRepository.ts, lib/userSecurityRepository.ts, lib/llmClient.ts, lib/fakeLlmClient.ts, lib/authBackendClient.ts, lib/fakeAuthBackendClient.ts
tests/lib/: repositories.test.ts, serverAdmin.test.ts, llmClient.test.ts, authBackendClient.test.ts, fakeAdminDb.ts (helper, in-memory PostgREST stand-in)

## Exports
- serverAdmin: `createServerAdmin(backendUrl: string, options?: { awsCredentialsProvider? }): ServerAdmin` (= BackendClient from `createClient(url, { awsCredentialsProvider })`, SigV4 => service_role). Default provider is `defaultChainCredentialsProvider` from `@aws-amplifygen3/auth-js/server`, resolved lazily. Only file that builds it (a test greps lib/ for this). Note: this is the Data API client, not auth-js's `createServerAdmin` (that one is the auth `/admin/*` surface).
- loginAttemptRepository: `type AdminDb = Pick<ServerAdmin,"from">`; `hashEmail(email): string` (SHA-256 hex of lowercased email); `createLoginAttemptRepository(db): { isLocked(email, nowMs): Promise<boolean>; record(email, nowMs, success): Promise<{rejected: boolean}> }`
- rateLimitRepository: `createRateLimitRepository(db): { consume(userId, nowMs): Promise<{allowed: boolean}> }` (denied requests are not written)
- secondStepSendRepository: `createSecondStepSendRepository(db): { getLastSentAt(email): Promise<number|undefined>; markSent(email, nowMs): Promise<void> }`
- userSecurityRepository: `createUserSecurityRepository(db): { markEnrolled(userId, now?): Promise<void>; isEnrolled(userId): Promise<boolean> }`
- llmClient: `interface LlmClient { streamCompletion(messages: ContextMessage[], signal: AbortSignal): AsyncIterable<string> }`; `createOpenAiLlmClient({ apiKey, model, maxCompletionTokens?=2048, baseUrl?, fetch? })`; `LlmRefusedError {kind:"refused", reason:"content_filter"|"refusal"}`; `LlmUpstreamError {kind:"upstream", status, code?, rateLimited}` (429 => `rate_limited`, else `upstream_error`). Abort rejects with the fetch AbortError (caller maps to timeout/deadline).
- fakeLlmClient: `createFakeLlmClient({ chunks, then?: {refuse}|{upstreamStatus}, delayMs? })` with `.calls`.
- authBackendClient: `createAuthBackendClient({ backendUrl, publishableKey, fetch? }): AuthBackendClient` with signUp, signInEmail, sendOtp, verifyOtp, resendVerificationEmail, signOut, changePassword, getToken. Each returns `AuthResult<T>` = `{ok:true,status,data,setCookies}` | `{ok:false,status,code?,message?,retryAfterSeconds?,setCookies}`. Session/ticket cookies are passed in as a `cookie` header string. Helpers: `parseSetCookie(raw)`, `toCookieHeader(setCookies)` (drops empty/expired). `SetCookie = {name,value,raw,maxAge?,expires?}`.
- fakeAuthBackendClient: `createFakeAuthBackendClient(script?)` (per-method result or function; default empty 200) with `.calls`.

## Behaviour
- Rate limit and login attempts: read row, apply core `checkRate` / `recordLoginAttempt`, then insert (version 0; a duplicate-key error 23505 means lost race) or `update ... where key and version = old` returning rows (0 rows = lost race). Up to 5 tries, then throws "conflict". Old timestamps/failures are dropped by the core functions on the next write. Rejected (locked) attempts are not written.
- Every call sends `apikey` + `Origin` = origin of backendUrl; `redirect: "manual"`; bodies never contain trustDevice/revokeOtherSessions (tested).

## Results
- `pnpm vitest run tests/lib/<4 files>`: 4 files, 29 tests passed.
- `pnpm typecheck`: exit 0. `@app/core` alias already existed (tsconfig paths + vitest alias).

## gpt-6-luna finding
https://developers.openai.com/api/docs/models/gpt-6-luna lists Chat Completions (`v1/chat/completions`) as "Supported", Responses "Supported", and `streaming` under supported features. Caveats on that page: Chat Completions function calling only with `reasoning_effort: none` (we use no tools); reasoning model, so I send `max_completion_tokens` (not `max_tokens`). Stream shape (`delta.content`, `delta.refusal`, `finish_reason: content_filter`) checked at https://developers.openai.com/api/reference/resources/chat/subresources/completions/streaming-events . The general models page only mentions the Responses API, which is why r2d flagged it. No real call was made (no key).

## Unverified assumptions
- `GET /auth/token` returns `{ token }`: inferred from auth-js code (`body.token`), not run.
- Body fields: sign-up `{email,password,name,callbackURL}`, sign-in `{email,password}`, verify-otp `{code}`, send-otp `{}`, send-verification-email `{email,callbackURL?}`, change-password `{currentPassword,newPassword}`: from the d.ts doc comments (paths verified there; bodies for send-otp/sign-out are my choice of `{}`).
- Error body shape `{code,message}` and `retryAfter`/`Retry-After` for 429: assumed (BetterAuth style); platform code names are still to be confirmed with `local run`.
- Whether the backend accepts a server-side POST with `Origin` set to its own origin: per design, not run.
- The `second_step` two-factor cookie name/attributes are never read by name; ticket sealing is the caller's job (core `sealTicket`).
- SigV4 default provider needs `@aws-sdk/credential-providers` at runtime on a deployed backend; it is not in package.json (I may not add it). Local backend ignores it.
- Repositories were tested against an in-memory fake of PostgREST, not a real Postgres (task 6.9 covers that for conversations only). `bigint[]`/`bigint` columns are assumed to return as JSON numbers.
- Not run: `pnpm test` whole suite, other workers' lib tests. No git, install or cloud commands.
