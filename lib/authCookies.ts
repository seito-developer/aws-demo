// Server-side only. Cookie helpers for the /api/auth/* routes (tasks 8.1).
// Cookie names of the backend are never hard-coded: the session cookie is found by the
// `session_token` suffix in the backend's Set-Cookie lines and keeps the name it came with.
// Nothing here logs. Never put a value from this file into a log line.
import { openTicket, sealTicket, type OpenTicketResult, type TicketPayload } from "@app/core";
import { randomBytes } from "node:crypto";
import type { SetCookie } from "./authBackendClient";

export const TICKET_COOKIE_NAME = "ticket";
export const TICKET_PATH = "/api/auth";
export const TICKET_TTL_SECONDS = 600;

export type NamedCookie = { name: string; value: string };

/** Value of one request cookie, or undefined. Values are returned as sent (not decoded). */
export function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie");
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

/** `TICKET_SEAL_KEY` is base64 of 32 bytes (`openssl rand -base64 32`). */
export function ticketKeyFromSecret(secret: string): Uint8Array {
  return new Uint8Array(Buffer.from(secret, "base64"));
}

function serialize(name: string, value: string, attrs: string[]): string {
  return [`${name}=${value}`, ...attrs].join("; ");
}

/** Set-Cookie line for the ticket: HttpOnly, Secure, SameSite=Lax, Path=/api/auth, 10 minutes. */
export function ticketSetCookie(
  payload: TicketPayload,
  key: Uint8Array,
  nowMs: number,
  randomIv: () => Uint8Array = () => new Uint8Array(randomBytes(12)),
): string {
  const token = sealTicket(payload, key, nowMs, TICKET_TTL_SECONDS * 1000, randomIv);
  return serialize(TICKET_COOKIE_NAME, token, [
    `Max-Age=${TICKET_TTL_SECONDS}`,
    `Path=${TICKET_PATH}`,
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
  ]);
}

export function ticketClearCookie(): string {
  return serialize(TICKET_COOKIE_NAME, "", ["Max-Age=0", `Path=${TICKET_PATH}`, "HttpOnly", "Secure", "SameSite=Lax"]);
}

/** Opens the ticket cookie of a request. `missing` means there was no ticket cookie at all. */
export function readTicket(request: Request, key: Uint8Array, nowMs: number): OpenTicketResult | { ok: false; reason: "missing" } {
  const token = readCookie(request, TICKET_COOKIE_NAME);
  if (!token) return { ok: false, reason: "missing" };
  return openTicket(token, key, nowMs);
}

function isLive(c: SetCookie, now: Date): boolean {
  return c.value !== "" && !(c.maxAge !== undefined && c.maxAge <= 0) && !(c.expires !== undefined && c.expires <= now);
}

/**
 * The backend's session cookie (name ends with `session_token`, value not empty).
 * Tracked per name: the cloud backend clears other variants (e.g. `__Secure-…session_token=; Max-Age=0`)
 * after setting the live `__Host-…session_token`, and a clear of one name must not drop another name.
 * Of the names still live, the one set last wins.
 */
export function findSessionCookie(setCookies: SetCookie[], now: Date = new Date()): SetCookie | undefined {
  const live = new Map<string, SetCookie>();
  for (const c of setCookies) {
    if (!c.name.endsWith("session_token")) continue;
    live.delete(c.name);
    if (isLive(c, now)) live.set(c.name, c);
  }
  return [...live.values()].pop();
}

/** All cookies with a value (the two-factor state). The session cookie is not excluded: it is not issued at this step. */
export function liveCookies(setCookies: SetCookie[], now: Date = new Date()): NamedCookie[] {
  const live = new Map<string, string>();
  for (const c of setCookies) {
    if (isLive(c, now)) live.set(c.name, c.value);
    else live.delete(c.name);
  }
  return [...live].map(([name, value]) => ({ name, value }));
}

/** Cookie request header for the backend. */
export function cookieHeader(cookies: NamedCookie[]): string {
  return cookies.map((c) => `${c.name}=${c.value}`).join("; ");
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Set-Cookie line for the app's session cookie: the backend's value is decoded, then written
 * HttpOnly, Path=/, SameSite=Lax, and Secure when deployed. Names with the `__Secure-` prefix are always Secure.
 */
export function sessionSetCookie(session: NamedCookie & { maxAge?: number }, secure: boolean): string {
  const attrs = ["Path=/", "HttpOnly", "SameSite=Lax"];
  if (session.maxAge !== undefined) attrs.unshift(`Max-Age=${session.maxAge}`);
  if (secure || session.name.startsWith("__Secure-") || session.name.startsWith("__Host-")) attrs.push("Secure");
  return serialize(session.name, encodeURIComponent(safeDecode(session.value)), attrs);
}

/** Set-Cookie line that deletes the session cookie of the given name. */
export function sessionClearCookie(name: string, secure: boolean): string {
  const attrs = ["Max-Age=0", "Path=/", "HttpOnly", "SameSite=Lax"];
  if (secure || name.startsWith("__Secure-") || name.startsWith("__Host-")) attrs.push("Secure");
  return serialize(name, "", attrs);
}

/** Names of cookies in the request that look like a session cookie (for sign-out). */
export function sessionCookieNames(request: Request): string[] {
  const header = request.headers.get("cookie") ?? "";
  const names: string[] = [];
  for (const part of header.split(";")) {
    const name = part.split("=")[0]?.trim() ?? "";
    if (name.endsWith("session_token")) names.push(name);
  }
  return names;
}

/** The Cookie header to send to the backend for a signed-in request: the session cookies of the request as they came. */
export function sessionCookieHeader(request: Request): string {
  const header = request.headers.get("cookie") ?? "";
  return header
    .split(";")
    .map((p) => p.trim())
    .filter((p) => (p.split("=")[0] ?? "").endsWith("session_token") && p.includes("="))
    .join("; ");
}
