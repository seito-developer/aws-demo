// Server-side only. Access log (task 11.2, Requirement 5.6).
// One JSON line per request with exactly: time, method, path, status, requestId.
// The path has no query string or fragment (a confirmation link token can sit in a query).
// Nothing else is ever read from the request or the response: no body, no headers, no cookies.
// (The brief names this file lib/accessLog.ts; the task text says lib/access-log.ts.)

export type AccessLogEntry = { time: string; method: string; path: string; status: number; requestId: string };

export function formatAccessLog(input: { now: Date; method: string; url: string; status: number; requestId: string }): string {
  let path: string;
  try {
    path = new URL(input.url, "http://localhost").pathname;
  } catch {
    path = "-";
  }
  const entry: AccessLogEntry = {
    time: input.now.toISOString(),
    method: input.method,
    path,
    status: input.status,
    requestId: input.requestId,
  };
  return JSON.stringify(entry);
}

/** Writes one line for a finished request. A failing sink must never break the response. */
export function recordAccess(
  sink: ((line: string) => void) | undefined,
  input: { now: Date; request: Request; status: number; requestId: string },
): void {
  if (!sink) return;
  try {
    sink(formatAccessLog({ now: input.now, method: input.request.method, url: input.request.url, status: input.status, requestId: input.requestId }));
  } catch {
    // swallowed on purpose
  }
}

/** Default sink: stdout (error output is used for error logs). */
export const stdoutAccessSink = (line: string): void => console.log(line);
