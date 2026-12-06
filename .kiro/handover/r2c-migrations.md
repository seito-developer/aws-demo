# R2c hand-over: migrations and structure test (tasks 4.1-4.6)

## Files
- `migrations/0001_user_security.sql`, `0002_conversations.sql`, `0003_messages.sql`, `0004_server_tables.sql`
- `tests/migrations.test.ts` (19 tests)
- `package.json`: added only `"check:migrations": "aws amplifygen3 local db lint --level error --fail-on error"`

## Naming
`aws amplifygen3 local migration create` writes `<YYYYMMDDHHMMSS>_<slug>.sql`, but `apply` just runs files in `migrations/`. I used the tasks.md names (`0001_...`), which sort in dependency order. The CLI docs do not say it rejects other names; `local migration apply` was not run (needs Docker), so this is unconfirmed. Later migrations made with `create` get a timestamp and sort after `0004`.

## Tables and policies
| Table | Grant | RLS | Policies |
|---|---|---|---|
| user_security | `authenticated`: SELECT only | on | select: `(select auth.uid()) = user_id` |
| conversations | `authenticated`: select/insert/update/delete | on | 4 owner policies (`(select auth.uid()) = owner_id`); 2FA `exists` on user_security in select, insert, update `using`, delete; update `with check` is owner only |
| messages | same as conversations | on | same 4 policies plus 2FA `exists`; insert and update `with check` also require `exists` on a visible own conversation |
| rate_limits, login_attempts, second_step_sends | none (`revoke all` from anon, authenticated) | on | none; service_role only |

- Trigger `messages_touch_conversation` (after insert) calls `touch_conversation_updated_at()`: `security invoker`, `set search_path = ''`.
- Beyond the spec: `messages` has indexes on `owner_id` and `(conversation_id, created_at)`; the `revoke all` line in 0004 guards against default grants.
- Decision: `messages` also has UPDATE and DELETE policies ("same shape" as conversations in design.md). Drop UPDATE if messages should be immutable.
- No `USING (true)`, no SECURITY DEFINER, no `disable row level security`, no grants to anon.

## Tests
`pnpm vitest run tests/migrations.test.ts`: 1 file, 19 tests passed. It runs without Docker. It strips SQL comments before matching.

## Lint
`aws amplifygen3 local db lint` was NOT run: it needs the running local stack and Docker, and the daemon is off. Migrations are also not applied, so the SQL is syntax-unchecked by Postgres. Run `pnpm check:migrations` after `local run` once Docker is up. Expect warnings (not errors) for the server-only tables: "RLS on with no policy" and "no grant".
