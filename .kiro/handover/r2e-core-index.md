# R2.5 core index hand-over (tasks 2.32, 3)

`packages/core/src/index.ts` is `export * from` for all 15 other files in `src/` (authConstants, authErrors, authValidation, buildContext, conversationJson, enterKey, logFormat, publicNotice, rateLimit, resend, routeGuard, sortConversations, ticket, types, validateMessage). No name clashes (checked all `export` lines). If a new src file is added, add a line.

## Runtime exports (checked by `test/index.test.ts`, 34 names)
- Constants: VERIFICATION_CODE_TTL_SECONDS, VERIFICATION_LINK_TTL_SECONDS, SECOND_STEP_MAX_WRONG_CODES, RESEND_COOLDOWN_MS, CREDENTIAL_FAILURE_CODES, CREDENTIAL_FAILURE_MESSAGE, MIN_PASSWORD_LENGTH, RATE_LIMIT, RATE_WINDOW_MS, LOGIN_MAX_FAILURES, LOGIN_FAILURE_WINDOW_MS, LOGIN_LOCK_MS, MAX_MESSAGE_LENGTH
- Functions: mapAuthError, mapSecondStepError, validateSignUp, validatePasswordChange, buildContext, newConversationId, serializeConversation, parseConversation, decideEnterKey, formatErrorLog, publicNotice, checkRate, recordLoginAttempt, evaluateResend, decideRoute, sortConversationsForList, sortMessagesForDisplay, sealTicket, openTicket, validateMessage, accumulateChunks

## Type-only exports (not testable at runtime)
Role, Message, Conversation, ContextMessage, ParseResult, SecondStepErrorView, SignUpReason, PasswordChangeReason, SignUpValidation, PasswordChangeValidation, EnterKeyAction, PublicNoticeKind, RateLimitState, LoginAttemptState, ResendDecision, AuthState, RouteDecision, TicketPayload, OpenTicketResult, MessageValidation.

## Results (run)
- `pnpm --filter @app/core test`: 15 files, 78 tests, all pass.
- `pnpm typecheck` (core, then root): exit 0.
- No failing tests in other files. No git, install, or cloud commands.
- Reminder: the 2.20 error code names are still unverified (see r2b-core-b.md).
