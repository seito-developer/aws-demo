import { protectedRoute, type RouteCtx } from "../../../../lib/protectedRoute";
import { getAuthRouteDeps } from "../_shared";
import { handleSignOut } from "../_protectedHandlers";

const handler = protectedRoute(({ request }) => handleSignOut(request, getAuthRouteDeps()));

export async function POST(request: Request, ctx: RouteCtx): Promise<Response> {
  return handler(request, ctx);
}
