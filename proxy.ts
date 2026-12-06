// Route guard (task 10.1). Next 16 names this file `proxy.ts` (`middleware.ts` is deprecated; see
// node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md). Cookie presence only.
import { NextResponse, type NextRequest } from "next/server";
import { guard } from "./lib/proxyGuard";

export function proxy(request: NextRequest): NextResponse {
  const { pathname, search } = request.nextUrl;
  const result = guard({ pathname, search, cookies: request.cookies.getAll() });
  if (result.action === "redirect") return NextResponse.redirect(new URL(result.to, request.url));
  const response = NextResponse.next();
  for (const name of result.clearCookies) {
    response.cookies.set(name, "", { maxAge: 0, path: "/", httpOnly: true, secure: true, sameSite: "lax" });
  }
  return response;
}

export const config = {
  // /api/* answers 401 itself (lib/protectedRoute.ts); static assets are not guarded.
  matcher: ["/((?!api/|_next/|favicon.ico).*)"],
};
