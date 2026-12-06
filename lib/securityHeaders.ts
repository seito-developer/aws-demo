// Security headers for next.config.ts `headers()` (task 11.1, Requirement 6.3).
// The browser never calls the Amplify backend directly, so connect-src is 'self' only.
// shortcut: script-src/style-src need 'unsafe-inline' because Next inlines hydration scripts and no nonce is set up;
// move to a nonce via the proxy when that matters.

export type HeaderEntry = { key: string; value: string };

export function buildCsp(isDev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(isDev: boolean = process.env.NODE_ENV !== "production"): HeaderEntry[] {
  return [
    { key: "Content-Security-Policy", value: buildCsp(isDev) },
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "same-origin" },
  ];
}
