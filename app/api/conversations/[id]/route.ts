import { deleteConversationHandler, getConversationHandler } from "../../../../lib/chatApi";
import type { RouteCtx } from "../../../../lib/protectedRoute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: RouteCtx): Promise<Response> {
  return getConversationHandler()(request, ctx);
}

export async function DELETE(request: Request, ctx: RouteCtx): Promise<Response> {
  return deleteConversationHandler()(request, ctx);
}
