# R1 scaffold hand-over (tasks 1.1, 1.2)

## What `aws amplifygen3 local init --type fullstack` generated
- `amplify.jsonc`: minimal only (`name`, `env.production/preview`, `deploy`, `backend: {}`). NOT the full commented config the review expected. Task 5.1 must add the auth/session/twoFactor keys itself.
- `migrations/` (empty), `.secrets/db_password`, `amplify.local.json` (project name `kiro-demo-8709b0`).
- Appended `/amplify.local.json` to `.gitignore`.
- Installed `@aws-amplifygen3/{backend-client-js,auth-js,postgrest-js,db-js}` ^1.0.0 into `package.json`.
- NO Next.js app. I created a minimal App Router skeleton: `app/layout.tsx`, `app/page.tsx`, `next.config.ts`, `tsconfig.json`.
- Problem: init ran **npm** (no lockfile yet) and wrote `package-lock.json`. I deleted it and `node_modules`, then ran `pnpm add`. Only `pnpm-lock.yaml` exists now.
- Problem for task 5.1: `amplify.jsonc` has `deploy.install: "npm install"`, `build: "npm run build"`, `output_directory: "dist"`. I did not change it. Change install/build to pnpm, and check the output directory for Next.js.

## Commands (run from the repo root)
- Core tests: `pnpm --filter @app/core test`
- One core file: `pnpm --filter @app/core exec vitest run test/<file>.test.ts`
- Root tests: `pnpm vitest run tests/<file>.test.ts` (all: `pnpm vitest run`)
- Typecheck: `pnpm typecheck` (core, then root). Core only: `pnpm --filter @app/core typecheck`
- Everything: `pnpm test`
- Prereqs: `scripts/check-prereqs.sh` (fails while the Docker daemon is off)
- Verified: core test, root smoke test and typecheck pass.

## Dependencies (all at root; `packages/core` has none of its own and resolves from root `node_modules`)
dependencies: next 16.5.0, react 19.3.1, react-dom 19.3.1, zod 4.6.7, js-tiktoken 1.0.21, @aws-amplifygen3/auth-js 1.0.0, backend-client-js 1.0.0, db-js 1.0.0, postgrest-js 1.0.0
devDependencies: typescript 7.0.2, vitest 5.1.2, fast-check 4.11.0, @types/node 26.6.11, @types/react 19.3.3, @types/react-dom 19.3.0
- No OpenAI SDK: design.md uses Chat Completions via fetch (`LlmClient`). No Playwright, jsdom or testing-library. Property 12 (HTML escape) can use `react-dom/server` (installed).
- No eslint/prettier (not in the spec).
- Nobody may run `pnpm install` or `pnpm add` after R1.

## Layout and naming
- `packages/core` is `@app/core` (private, type module, `main` = `src/index.ts`). `src/types.ts` has Role, Message, Conversation. `src/index.ts` is only `export * from "./types";`.
- Rule: one file per task, `packages/core/src/<camelCaseName>.ts`, tests in `packages/core/test/<camelCaseName>.test.ts` (or `<name>.property.test.ts`). Import with relative paths (`../src/<file>`). Only task 2.32 edits `src/index.ts`.
- Core vitest: environment node, includes `test/**/*.test.ts`. Root vitest: environment node, includes `tests/**/*.test.ts` (tasks 4.5, 5.3 go in `tests/`). `packages/core/test/types.test.ts` and `tests/smoke.test.ts` are placeholders; delete if unwanted.
- Root `tsconfig.json` covers `app`, `lib`, `tests`; excludes `packages` (core has its own). `lib/` does not exist yet.
- README has Prerequisites plus three empty headings: Secrets, Region and spend limit, Release: SES and Japanese email templates.
- `.gitignore`: kept old lines; has `.secrets/`, `/amplify.local.json`, `.env`, `.env.*`, `node_modules/`, `.next/`, `*.db`, `*.sqlite*`, `next-env.d.ts`, `*.tsbuildinfo`.

## Not done / notes
- No git commands run. `permissions.yaml` deletion untouched. No cloud commands. Docker daemon was not needed or used.
- `pnpm-lock.yaml` is new and untracked; the integrator must add it.
- `next build` was not run.
