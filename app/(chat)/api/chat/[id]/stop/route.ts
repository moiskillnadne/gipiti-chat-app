import { ChatSDKError } from "@/lib/errors";
import { auth } from "@/server/modules/auth/next-auth";
import { stopBodySchema } from "../../_lib/stop-body";
import { stopTurn } from "../../_lib/stop-turn";

/**
 * "Stop" button: ask whichever instance is generating the text answer of turn
 * `turnId` to abort. The abort itself happens on that instance;
 * this only delivers the signal, so it answers 204 as soon as the signal is
 * handed over.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: chatId } = await params;

  const session = await auth();
  if (!session?.user) {
    return new ChatSDKError("unauthorized:chat").toResponse();
  }

  let turnId: string;
  try {
    ({ turnId } = stopBodySchema.parse(await request.json()));
  } catch {
    return new ChatSDKError("bad_request:api").toResponse();
  }

  const refusal = await stopTurn({ userId: session.user.id, chatId, turnId });
  if (refusal) {
    return refusal.toResponse();
  }

  return new Response(null, { status: 204 });
}
