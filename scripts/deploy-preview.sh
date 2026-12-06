#!/usr/bin/env bash
# Deploys to the non-production `preview` environment only.
# Run it by hand: `pnpm deploy:preview`. Do not run it from automation.
# It stops at the first failing check, before anything is uploaded.
set -euo pipefail

pnpm exec next build
pnpm check:migrations
pnpm check:bundle

aws amplifygen3 deploy --env preview
