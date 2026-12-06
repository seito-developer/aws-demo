# AI Chatbot

## Prerequisites

- Node.js 22 or later
- pnpm 10 (use pnpm only, never npm)
- Docker or Finch, with the daemon running (needed for local run)
- The `amplifygen3` command of the AWS CLI

Check them with:

```bash
scripts/check-prereqs.sh
```

## Secrets

Secrets are never written in code, `amplify.jsonc` or git. The server reads them at run time.

Deployed: set each secret. The CLI asks for the value in a hidden prompt.

```bash
aws amplifygen3 var set OPENAI_API_KEY --secret
aws amplifygen3 var set TICKET_SEAL_KEY --secret
```

`TICKET_SEAL_KEY` is a 32-byte key. Make one with `openssl rand -base64 32`.

Local: put `NAME=value` lines in the `.secrets/` folder. Git ignores it.

Other settings (not secret): `OPENAI_MODEL`, `SYSTEM_PROMPT`, `AMPLIFY_BACKEND_URL`, `AMPLIFY_BACKEND_PUBLISHABLE_KEY`. Never use `NEXT_PUBLIC_*` for them.

## Deploy to preview

Deploy runs only to the non-production `preview` environment. It is a manual step.

```bash
pnpm deploy:preview
```

The script runs `next build`, `check:migrations` and `check:bundle`. If one fails, it stops and deploys nothing. Then it runs `aws amplifygen3 deploy --env preview`.

Before the first deploy, confirm that Amplify Gen 3 and Aurora PostgreSQL work in your Region and plan (open item 4 in the spec).

Production deploy and data deletion are out of scope for this workflow. Do them only after the user gives explicit consent, and by hand. This repo has no script for them. No script runs `local reset` or `--allow-destroy`.

## Region and spend limit

All resources go in the project's one Region. Do not create resources in another Region.

Confirm the Region: AWS Settings > View all projects > Overview > Additional Info > Region. If you cannot see it, look in `~/.aws/config`.

If an operation that worked before suddenly fails with Access Denied, check the spend limit first. A paid plan can have a limit that pauses the project when it is passed. Open AWS Settings > Billing. Only a project owner can change the limit.

## Release: SES and Japanese email templates

During development, the shared Amplify sender is fine. It sends at most 100 mails a day, and the text is English only.

Before the public release, switch to Amazon SES SMTP and Japanese templates:

1. In Amazon SES, verify the sender address or domain you will send from. Get SMTP credentials for it.
2. Set the SMTP server in `amplify.jsonc` under `backend.auth.platform.customEmail.smtp` (at the root for all environments, or inside `env.<name>`). Put in the host, port and sender address only.
3. Keep the SMTP user name and password out of `amplify.jsonc` and git. Store them as secrets with `aws amplifygen3 var set <NAME> --secret`, as in the Secrets section.
4. Write the starter templates: `aws amplifygen3 templates scaffold`. It makes `email-templates/<flow>.html`.
5. For Japanese, copy each file you need to `email-templates/<flow>.ja.html` (for example `verification.ja.html`) and translate it. Translate the `{{!subject: ...}}` line too. Keep the `{{...}}` variables as they are.
6. Check them: `aws amplifygen3 templates validate`.
7. Deploy to `preview` first and test a real sign-up mail.

Templates apply only when `platform.customEmail.smtp` is set. Locally they need a real SMTP server over TLS, not Mailpit.

Not verified: the exact field names inside `customEmail.smtp` (host, port, user, password keys) and how a secret is referenced there. Read them from the Amplify Gen 3 docs or the config schema before editing.
