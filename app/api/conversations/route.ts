import { createConversationHandler, listConversationsHandler } from "../../../lib/chatApi";
import type { RouteCtx } from "../../../lib/protectedRoute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: RouteCtx): Promise<Response> {
  return listConversationsHandler()(request, ctx);
}

export async function POST(request: Request, ctx: RouteCtx): Promise<Response> {
  return createConversationHandler()(request, ctx);
}
