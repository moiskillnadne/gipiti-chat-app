import { UI_MESSAGE_STREAM_HEADERS } from "ai";
import { ChatSDKError } from "@/lib/errors";
import { recordLegacyHit } from "@/server/http/legacy-hit";
import { recordUserActivity } from "@/server/http/record-user-activity";
import { auth } from "@/server/modules/auth/next-auth";
import { deleteChatById } from "@/server/modules/chat/queries/delete-chat-by-id";
import { getChatById } from "@/server/modules/chat/queries/get-chat-by-id";
import { handleChatError } from "./_lib/handle-error";
import { parseRequestBody } from "./_lib/parse-request";
import { logChatRefused } from "./_lib/refusal-log";
import { runChatTurn } from "./_lib/run-chat-turn";

// The GA maximum for Pro with Fluid compute: long reasoning answers need more
// than the 300s project default. Above 800s the platform limit is beta-only.
export const maxDuration = 800;

export async function POST(request: Request) {
  const turnStartedAt = Date.now();

  const parsed = await parseRequestBody(request);
  if (!parsed.ok) {
    logChatRefused({
      code: "bad_request:api",
      status: parsed.response.status,
      chatId: parsed.rawChatId,
    });
    return parsed.response;
  }

  const session = await auth();
  if (!session?.user) {
    logChatRefused({
      code: "unauthorized:chat",
      status: 401,
      chatId: parsed.body.id,
    });
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  // Catches tabs left open across Moscow midnight that chat without reloading.
  recordUserActivity(session.user.id);

  const result = await runChatTurn({
    body: parsed.body,
    userId: session.user.id,
    request,
    startedAt: turnStartedAt,
  });
  if (result.status === "refused") {
    return handleChatError(result.error, request, {
      userId: session.user.id,
      chatId: parsed.body.id,
    });
  }

  return new Response(result.stream, { headers: UI_MESSAGE_STREAM_HEADERS });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatSDKError("bad_request:api").toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  recordLegacyHit("DELETE /api/chat");

  const chat = await getChatById({ id });

  if (chat?.userId !== session.user.id) {
    return new ChatSDKError("forbidden:chat").toResponse();
  }

  const deletedChat = await deleteChatById({ id });

  return Response.json(deletedChat, { status: 200 });
}
