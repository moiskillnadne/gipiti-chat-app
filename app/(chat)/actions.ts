"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { ChatSDKError } from "@/lib/errors";
import { recordLegacyHit } from "@/server/http/legacy-hit";
import { auth } from "@/server/modules/auth/next-auth";
import { deleteTrailingMessagesForUser } from "@/server/modules/chat/delete-trailing-messages";

export async function saveWebSearchEnabledAsCookie(enabled: boolean) {
  const cookieStore = await cookies();
  cookieStore.set("web-search-enabled", enabled ? "1" : "0");
}

export async function saveProjectAsCookie(projectId: string | null) {
  const cookieStore = await cookies();
  if (projectId) {
    cookieStore.set("chat-project", projectId);
  } else {
    cookieStore.delete("chat-project");
  }
}

// Server actions are public endpoints: check the session and ownership here,
// never trust the caller.
export async function deleteTrailingMessages({ id }: { id: string }) {
  const session = await auth();

  if (!session?.user?.id) {
    throw new ChatSDKError("unauthorized:chat");
  }

  recordLegacyHit("action deleteTrailingMessages");

  const messageId = z.string().uuid().safeParse(id);

  if (!messageId.success) {
    throw new ChatSDKError("bad_request:chat");
  }

  await deleteTrailingMessagesForUser({
    messageId: messageId.data,
    userId: session.user.id,
  });
}
