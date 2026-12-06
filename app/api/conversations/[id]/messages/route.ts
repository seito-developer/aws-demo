import { sendMessageHandler } from "../../../../../lib/chatApi";
import type { RouteCtx } from "../../../../../lib/protectedRoute";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// The platform limit is 60 s; the handler ends the stream itself at 55 s.
export const maxDuration = 60;

export async function POST(request: Request, ctx: RouteCtx): Promise<Response> {
  return sendMessageHandler()(request, ctx);
}
