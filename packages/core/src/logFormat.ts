// Requirement 5.6
const SENSITIVE_KEYS: ReadonlySet<string> = new Set([
  "content", "password", "token", "authorization", "cookie", "apikey", "code", "otp",
  "verificationcode", "verificationlink", "twofactor", "ticket", "session",
]);

// 大文字小文字と記号（_ -）を無視して比較する（api_key も apikey として除去）
function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEYS.has(key.toLowerCase().replace(/[^a-z0-9]/g, ""));
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (!isSensitiveKey(k)) out[k] = redact(v);
    }
    return out;
  }
  return value;
}

export function formatErrorLog(input: {
  occurredAt: string;
  errorType: string;
  requestId: string;
  context?: Record<string, unknown>;
}): string {
  const entry: Record<string, unknown> = {
    occurredAt: input.occurredAt,
    errorType: input.errorType,
    requestId: input.requestId,
  };
  if (input.context !== undefined) entry.context = redact(input.context);
  return JSON.stringify(entry);
}
