"use server";

import { cookies } from "next/headers";
import { z } from "zod";
import { ChatSDKError } from "@/lib/errors";
import { recordLegacyHit } from "@/server/http/legacy-hit";
import { auth } from "@/server/modules/auth/next-auth";
import { deleteTrailingMessagesForUser } from "@/server/modules/chat/delete-trailing-messages";

const WEB_SEARCH_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

/** Counts a call from a tab opened before the browser wrote these cookies. */
const recordSignedInLegacyHit = async (name: string): Promise<void> => {
  const session = await auth();

  if (session?.user?.id) {
    recordLegacyHit(name);
  }
};

export async function saveWebSearchEnabledAsCookie(enabled: boolean) {
  await recordSignedInLegacyHit("action saveWebSearchEnabledAsCookie");

  const cookieStore = await cookies();
  // Kept across browser restarts: the choice decides what the user pays for.
  cookieStore.set("web-search-enabled", enabled ? "1" : "0", {
    maxAge: WEB_SEARCH_COOKIE_MAX_AGE_SECONDS,
    path: "/",
    sameSite: "lax",
  });
}

export async function saveProjectAsCookie(projectId: string | null) {
  await recordSignedInLegacyHit("action saveProjectAsCookie");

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
