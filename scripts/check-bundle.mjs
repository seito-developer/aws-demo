// Task 11.4 / Requirements 6.1, 6.2, 6.9: secrets must not reach the browser.
// Run after `next build`: `pnpm check:bundle`. Scans the JS Next serves to clients (.next/static) and the NEXT_PUBLIC_* names.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OPENAI_KEY_LIKE = /sk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/;
const SEAL_KEY_NAME = "TICKET_SEAL_KEY";
const DIRECT_AUTH_CALL = /fetch\(\s*[`"']\/auth(?:[/?`"']|$)/;

/** Problems found in one client-served JS file. `secrets` are exact values to look for (e.g. the real env values). */
export function scanClientJs(name, source, secrets = []) {
  const problems = [];
  if (OPENAI_KEY_LIKE.test(source)) problems.push(`${name}: OpenAI-key-like string`);
  if (source.includes(SEAL_KEY_NAME)) problems.push(`${name}: contains ${SEAL_KEY_NAME}`);
  for (const s of secrets) if (s && s.length >= 8 && source.includes(s)) problems.push(`${name}: contains the value of a secret env var`);
  if (DIRECT_AUTH_CALL.test(source)) problems.push(`${name}: direct fetch to /auth (must go through /api/auth/*)`);
  return problems;
}

/** NEXT_PUBLIC_* names containing OPENAI or SEAL. */
export function badPublicNames(names) {
  return [...new Set(names)].filter((n) => /^NEXT_PUBLIC_/.test(n) && /OPENAI|SEAL/i.test(n));
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/** Names from the environment and from .env* / amplify.jsonc files in `root`. */
export function publicNamesIn(root, env = process.env) {
  const names = Object.keys(env);
  for (const f of readdirSync(root).filter((f) => f.startsWith(".env") || f === "amplify.jsonc")) {
    names.push(...(readFileSync(join(root, f), "utf8").match(/NEXT_PUBLIC_[A-Za-z0-9_]*/g) ?? []));
  }
  return names;
}

export function checkBundle(root, env = process.env) {
  const staticDir = join(root, ".next", "static");
  if (!existsSync(staticDir)) return { built: false, problems: [] };
  const secrets = [env.OPENAI_API_KEY, env.TICKET_SEAL_KEY];
  const problems = walk(staticDir)
    .filter((f) => f.endsWith(".js"))
    .flatMap((f) => scanClientJs(f.slice(root.length + 1), readFileSync(f, "utf8"), secrets));
  for (const n of badPublicNames(publicNamesIn(root, env))) problems.push(`${n}: NEXT_PUBLIC_* name contains OPENAI or SEAL`);
  return { built: true, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { built, problems } = checkBundle(process.cwd());
  if (!built) {
    console.error("check:bundle: .next/static not found. Run `pnpm next build` first.");
    process.exit(2);
  }
  if (problems.length > 0) {
    console.error(["check:bundle FAILED", ...problems].join("\n"));
    process.exit(1);
  }
  console.log("check:bundle OK");
}
