export type AuthState = "anonymous" | "authenticated";
export type RouteDecision =
  | { kind: "render" }
  | { kind: "redirect"; to: "/login" | "/chat" };

// Requirement 8.22, 9.5, 9.6
// クエリ文字列とハッシュは除いて比較する（/login?verified=1 は /login）。
// 末尾スラッシュ付き（/login/）や /loginx は /login ではない（公開ルートは /login だけ）。
export function decideRoute(pathname: string, auth: AuthState): RouteDecision {
  const path = pathname.split(/[?#]/, 1)[0];
  const isLogin = path === "/login";
  if (auth === "anonymous") return isLogin ? { kind: "render" } : { kind: "redirect", to: "/login" };
  if (isLogin || path === "/") return { kind: "redirect", to: "/chat" };
  return { kind: "render" };
}
