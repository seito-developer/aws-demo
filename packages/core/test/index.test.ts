import { describe, it, expect } from "vitest";
import * as core from "../src/index";

const EXPECTED = [
  "VERIFICATION_CODE_TTL_SECONDS", "VERIFICATION_LINK_TTL_SECONDS", "SECOND_STEP_MAX_WRONG_CODES", "RESEND_COOLDOWN_MS",
  "CREDENTIAL_FAILURE_CODES", "CREDENTIAL_FAILURE_MESSAGE", "mapAuthError", "mapSecondStepError",
  "MIN_PASSWORD_LENGTH", "validateSignUp", "validatePasswordChange",
  "buildContext", "newConversationId", "serializeConversation", "parseConversation",
  "decideEnterKey", "formatErrorLog", "publicNotice",
  "RATE_LIMIT", "RATE_WINDOW_MS", "checkRate", "LOGIN_MAX_FAILURES", "LOGIN_FAILURE_WINDOW_MS", "LOGIN_LOCK_MS", "recordLoginAttempt",
  "evaluateResend", "decideRoute", "sortConversationsForList", "sortMessagesForDisplay",
  "sealTicket", "openTicket", "MAX_MESSAGE_LENGTH", "validateMessage", "accumulateChunks",
];

describe("core index", () => {
  it.each(EXPECTED)("exports %s", (name) => {
    expect(core).toHaveProperty(name);
  });
});
