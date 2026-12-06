# R5a hand-over: Chat UI (tasks 10.1, 10.2, 10.3, 10.5, 10.6, 10.8, 10.9 for these pages, 11.1, 11.3)

## Files
- `proxy.ts` (10.1). Next 16.5 names it `proxy.ts` (`middleware.ts` is deprecated; checked `node_modules/next/dist/docs/.../proxy.md`). Matcher skips `/api/`, `/_next/`, `favicon.ico`. Logic is in `lib/proxyGuard.ts` (`guard()`, pure, uses core `decideRoute`).
- `lib/appAuth.ts` (10.3): `resolveAuthState(request, {getSession,isEnrolled})` (one JWT-expiry retry, like protectedRoute) and `appRedirectTarget`.
- `app/(app)/layout.tsx` (10.3): checks session + `second_step_enrolled` before rendering anything, then `AppNav` + `<main className="app-main">`. Imports `components/ui.css`.
- `app/(app)/chat/page.tsx`, `app/(app)/chat/[conversationId]/page.tsx`, `app/(app)/conversations/page.tsx` (thin shells).
- `lib/apiClient.ts`, `lib/streamClient.ts`, `lib/chatState.ts` (10.2, 10.5; chatState is the pure reducer).
- `lib/securityHeaders.ts` + `next.config.ts` (11.1).
- Components in `components/`: `AppNav`, `AiDisclaimer`, `MessageList`, `CopyButton`, `Composer`, `ChatView`, `ConversationList`, `DeleteConfirmDialog`, `ui.css`.
- Tests: `tests/ui/{proxyGuard,appAuth,streamClient,escape.property,chatUi,layout}.test.ts`, `tests/security/headers.test.ts`. Property 12, 14, 18 at 100-200 runs with the tag comment.

## Results
- `pnpm vitest run tests/ui tests/security`: 11 files, 92 tests pass. `pnpm typecheck`: exit 0.
- `pnpm next build` (stub env inline, once): compiled; all routes incl. `/chat`, `/chat/[conversationId]`, `/conversations`, `/login`, `/settings` and "Proxy (Middleware)" listed. Next rewrote root `tsconfig.json` (jsx `react-jsx`, added `.next/dev/types/**/*.ts` to include). I did not revert it.

## Behaviour to know
- **Reset loop guard**: a cookie that exists but is unusable (expired, second step not done) would loop `/login` -> `/chat` -> `/login`. So the layout and every 401 in the browser go to `/login?reset=1`; the proxy lets that URL through and clears all `*session_token` cookies. The login page (10.4) must render the sign-in form for `?reset=1` and must not redirect to `/chat` on it (its own server check sees "not enrolled" or "no session", so it should render anyway).
- `/` is redirected by the proxy by cookie presence; `app/page.tsx` is untouched.
- Chat: `client_message_id` = `crypto.randomUUID()` per send, reused on the "再送信" button (server replaces the old copy). New conversation: `POST /api/conversations` on first send, URL switches to `/chat/{id}` via `router.replace` only after `done`. If the first send fails, the empty conversation stays in the list (title empty, shown as 「（無題の会話）」).
- Errors: `deadline` shows "制限時間により応答が途中で打ち切られました。…" and keeps the text; `save_failed` keeps the screen; `rate_limited` asks to wait; `refused` has no resend; cut stream says "応答が中断されました". Stop button aborts and keeps received text. Send button is `disabled` while sending.
- Client files import single core files by relative path (`../packages/core/src/enterKey` etc.), NOT `@app/core`: the index re-exports `ticket.ts` which imports `node:crypto`. A test enforces this for `components/*.tsx`, `lib/apiClient|streamClient|chatState`.
- CSP: `script-src 'self' 'unsafe-inline'` (no nonce yet; Next inlines scripts), `'unsafe-eval'` only when NODE_ENV is not production. `connect-src 'self'`, `frame-ancestors 'none'`. Also HSTS 2y, X-Frame-Options DENY, nosniff, Referrer-Policy same-origin.

## For the login (10.4) and settings (10.7) workers
- Settings page lives under `app/(app)/settings/` and gets `AppNav` and the auth check from my layout for free. Do not add a second nav.
- Sign-out: after `POST /api/auth/sign-out` call `redirectToLogin()` from `lib/apiClient.ts` (hard navigation to `/login?reset=1`; drops all client state, Requirement 4.12). For 401 from your own fetches use `createApiClient`-style handling or `redirectToLogin()`.
- Login page styles: import `components/ui.css` (path from `app/(public)/login`: `../../../components/ui.css`) or add your own; classes `.btn`, `.btn--primary`, `.error`, `.muted`, `.page-title` are reusable. `.app-main` is the 60rem column.
- Keep client code free of the `@app/core` index (use relative single-file imports) and of `/auth` calls; `tests/ui/layout.test.ts` checks `components/*.tsx` only for files with the `.tsx` suffix directly in `components/` (subfolders `auth/`, `settings/` are not scanned).

## Not checked / limits
- **No browser run.** The 360px/1920px no-horizontal-scroll check (10.9) is a static test over `components/ui.css` and class choices only. Auto-scroll, clipboard copy, IME Enter handling, SSE streaming through the real route and Amplify adapter, and the proxy/layout redirects were not exercised in a browser or against a server. `renderToString` tests cannot run effects or events, so abort, resend, typing and Enter key behaviour are tested through the pure reducer, `streamMessage` with a fake fetch, and `decideEnterKey`, not through the DOM.
- `getSession`/`isEnrolled` in the layout use the real `defaultProtectedDeps()` (not run against a backend). The layout builds a `Request` with only the Cookie header.
- The layout redirects when the session is unusable but cannot delete the cookie itself (server components cannot); the proxy does it on `/login?reset=1`.
- Page bodies are client shells that fetch their data after load through the API (which checks auth itself), so nothing protected is generated before the layout decision. Next may still render page and layout in parallel.
- 10.9 items for Auth_Page, Settings_Page, sign-in-success and sign-out are the other worker's.
- Not done by design: 11.2 access log, 11.4 bundle check.
