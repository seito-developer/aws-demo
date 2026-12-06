# R3a hand-over: conversation repository (tasks 6.1-6.4)

## Files
- `lib/conversationRepository.ts`: `ConversationRepository` (list/get/put/delete), `InMemoryConversationRepository`, `ConversationLimitError`, `MAX_MESSAGES_PER_CONVERSATION` (200). `get`/`delete` take `ownerId`; `delete` returns boolean.
- `lib/postgresConversationRepository.ts`: `PostgresConversationRepository(client: UserDataClient)`.
- `lib/userDataClient.ts`: `createUserDataClient(backendUrl, publishableKey, userJwt)` -> `createClient(url, key, { webTokenProvider: () => jwt })`; type `UserDataClient`. Create per request.
- `tests/lib/conversationRepository.test.ts` (Property 5, Property 7 at 100 runs each, owner check, 200 limit), `tests/lib/postgresConversationRepository.test.ts` (mocked client, 7 tests).

## Config change (needed to resolve `@app/core`)
`node_modules/@app` does not exist. I added an alias in `vitest.config.ts` (`resolve.alias`) and `paths` in `tsconfig.json` (`"@app/core": ["./packages/core/src/index.ts"]`). No `baseUrl` (TypeScript 7 rejects it). Next.js builds may need `transpilePackages` or the same path: untested.

## Behavior
- Postgres `list` returns summaries (`messages: []`), ordered by `updated_at desc`. `get` loads messages by `created_at asc`. `Message.id` is stored in `messages.client_message_id`.
- `put`: throws `ConversationLimitError` if more than 200 messages, before any call. Then upserts the conversation (no `owner_id` sent; `default auth.uid()` and RLS decide), then one array `upsert` into `messages` with `onConflict: "conversation_id,client_message_id"` and `ignoreDuplicates: true`. Resend adds no rows.
- `put` sends the whole message list each time (shortcut, max 200 rows).
- Errors from the Data API throw `Error("conversation <action> failed: <message>")`. An RLS denial on insert surfaces this way.

## Results
- `pnpm vitest run tests/lib`: 2 files, 11 tests pass.
- `pnpm typecheck`: exit 0 (core, then root).

## Unverified assumptions
- The Data API types come from `@supabase/postgrest-js` (wrapped by `@aws-amplifygen3/postgrest-js`). I used its usual methods (`select`, `eq`, `order`, `maybeSingle`, `upsert` with `onConflict`/`ignoreDuplicates`, `delete().select()`). Types accepted, but no real call was made (Docker off, task 6.9).
- `upsert` with `ignoreDuplicates` becomes `ON CONFLICT DO NOTHING`; it needs only the INSERT policy. The conversation upsert (`ON CONFLICT DO UPDATE`) needs the UPDATE policy; it also rewrites `title`.
- The conversation `id` must be a uuid for Postgres. The in-memory version accepts any string.
- `webTokenProvider` with a loopback URL makes the user `authenticated` (per the d.ts docs).
- A client used with no `Database` type is `any`-typed, so column names are not type-checked.
- Not done: no git, no install, no edits to other lib/ files, package.json or packages/core.
