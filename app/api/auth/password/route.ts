import { protectedRoute, type RouteCtx } from "../../../../lib/protectedRoute";
import { getAuthRouteDeps } from "../_shared";
import { handlePasswordChange } from "../_protectedHandlers";

const handler = protectedRoute(({ request }) => handlePasswordChange(request, getAuthRouteDeps()));

export async function POST(request: Request, ctx: RouteCtx): Promise<Response> {
  return handler(request, ctx);
}
