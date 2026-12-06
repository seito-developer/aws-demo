# R4a hand-over: Chat_API (tasks 7.1-7.5)

## Files
- `lib/protectedRoute.ts` (7.1): `protectedRoute`, `json`, `defaultProtectedDeps`, `JwtExpiredError`, types `AuthedUser`, `ProtectedContext`, `ProtectedDeps`, `RouteCtx`.
- `lib/chatApi.ts` (7.2, 7.4; new, not in the brief): handler factories `listConversationsHandler`, `createConversationHandler`, `getConversationHandler`, `deleteConversationHandler`, `sendMessageHandler` (each `(deps?: ChatApiDeps) => (request, routeCtx?) => Promise<Response>`), `defaultChatApiDeps`, constants `FIRST_CHUNK_TIMEOUT_MS` (30000), `STREAM_DEADLINE_MS` (55000), `MAX_INPUT_TOKENS` (12000). Reason: Next route files may only export GET/POST/... and config, so logic lives here.
- `app/api/conversations/route.ts` (GET, POST), `app/api/conversations/[id]/route.ts` (GET, DELETE), `app/api/conversations/[id]/messages/route.ts` (POST; `maxDuration = 60`, `runtime = "nodejs"`). Imports are relative (no `@/` alias exists).
- `tests/api/`: `protectedRoute.test.ts` (6), `conversations.test.ts` (3, incl. Property 10 at 100 runs), `messages.test.ts` (15, incl. fake timers and fake-OpenAI integration), `helpers.ts`.
- No `lib/requestContext.ts` (not needed).

## protectedRoute API for task 8.6 (sign-out, password)
```ts
import { protectedRoute, json, type RouteCtx } from "../../../../lib/protectedRoute";
const handler = protectedRoute(async ({ request, user, requestId, params, logError }) => {
  // user = { id, jwt }; jwt is the user's JWT for createUserDataClient / Data API
  return json({ ok: true }, 200);
});
export async function POST(request: Request, ctx: RouteCtx) { return handler(request, ctx); }
```
- No session or expired session: `401 {"error":"unauthorized"}`. Second step not done (no readable `user_security` row, or not enrolled): `401 {"error":"second_step_required"}`. Handler throw: logs one JSON line (time, error type, request id only) and `500 {"error":"internal_error","requestId"}`.
- Session read: `createServerAuth({ baseUrl: <backendUrl>/auth, publishableKey, cookies: request })`, `getSession()`. JWT expiry: `isEnrolled` throws `JwtExpiredError` on a 401/PGRST301 from the Data API, then the session is read again once and the check retried once.
- `/api/auth/sign-out` and `/api/auth/password` also demand a finished second step with this helper (design lists them as protected paths).
- Tests: pass `deps` as second argument (`ProtectedDeps`: `getSession`, `isEnrolled`, `now`, `newRequestId`, `log`); see `tests/api/helpers.ts` `fakeAuth`.

## Behaviour
- Conversation routes: `GET /api/conversations` -> `{conversations:[{id,title,createdAt,updatedAt}]}`; `POST` -> 201 `{conversation}` (uuid id, empty title); `GET /{id}` -> `{conversation}`; `DELETE` -> 204. Other's or missing id: identical `404 {"error":"not_found"}`.
- Send: body `{content: string, messageId?: string}` (`messageId` = client id, `[A-Za-z0-9_-]{1,100}`, generated if absent). Order: parse (400 `bad_request`), `validateMessage` (400 `empty`/`too_long`), `consume` rate limit (429 + `Retry-After: 60`), `get` conversation (404), 409 `conversation_full` if over 200 messages, `buildContext`, stream. After the stream starts, status is always 200 and failures are SSE `error` events.
- SSE: `delta {text}`, `done {messageId, saved:true}`, `error {code, retryable}` (retryable false only for `refused`). Two separate AbortControllers: first-fragment (30 s, cleared on first fragment) and deadline (55 s from request start), plus the request signal.
- Save: one `repo.put` of history + user + assistant after the stream. Deadline: partial assistant text is saved, then `deadline`. If nothing was received, only the user message is saved. Client disconnect with partial text: saved. `timeout`, `upstream_error`, `rate_limited`, `refused`: nothing saved (so a resend with the same `messageId` does not duplicate). Save failure: `save_failed`. A resend with a known `messageId` replaces the old copy in the history.
- Title: first 40 code points of the first user message, set at the first save.
- Unexpected exceptions before streaming: 500 via protectedRoute. Unexpected non-LLM error inside the stream: logged by type, sent as `upstream_error`.
- Logs: only `formatErrorLog` with time, error type, request id. Message text never enters a log context.

## Results
- `pnpm vitest run tests/api`: 3 files, 24 tests pass.
- `pnpm typecheck`: exit 0.

## Unverified / notes
- Next runtime: not run under `next dev/build`. `maxDuration = 60` and `runtime = "nodejs"` exports are my assumption for the Amplify adapter. Streaming a `ReadableStream` Response with SSE through the adapter's CloudFront/Lambda path is unverified (buffering is possible).
- `createServerAuth` is given `cookies: request` and `baseUrl: <backendUrl>/auth`; not run against a backend. The `fresh` flag in `getSession` is unused by the default implementation (each call mints a new JWT).
- Expired-JWT detection (`status 401` or `code PGRST301` on the `user_security` read) is a guess about the Data API error shape.
- `user_security` read uses the user's JWT, relying on its `owner_select` policy (migration 0001).
- `MAX_INPUT_TOKENS` 12000 counts code points, not tokens (shortcut comment in code).
- `ConversationRepository.put` rewrites the conversation row on each save; a lost-update race between two sends on one conversation is not handled.
- `AbortSignal.any` needs Node 20.3+.
- No bugs found in earlier lib files. No git, install, cloud or network calls. Full `pnpm test` not run.
