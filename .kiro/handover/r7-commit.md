# R7 commit hand-over

Branch: `feature/ai-chatbot` (from 2dda436, spec/ai-chatbot untouched). Not pushed.

## Commits
- 0ae5173 Scaffold workspace and add core library
- c7f4a44 Add migrations and Amplify config
- 2a7167c Add server library, chat API and auth routes
- 81e76e0 Add chat and auth UI
- 061eeb2 Add README and hand-over notes

## Excluded (not staged)
permissions.yaml deletion (not ours, still uncommitted), .secrets/, amplify.local.json, node_modules, .next, *.tsbuildinfo, next-env.d.ts, .DS_Store, env files.

## Checks
- `pnpm typecheck` passed. `pnpm test`: core 15 files / 78 tests, root 29 files / 236 tests, all passed.
- Secret scan of the staged diff: no real keys. One `sk-proj...` string is a fake fixture in tests/bundleCheck.test.ts. No TICKET_SEAL_KEY values.
- Note: the commit message bodies list task groups by area, not exact numbers.
- Remaining `git status`: only the permissions.yaml deletion (this file is also untracked).
