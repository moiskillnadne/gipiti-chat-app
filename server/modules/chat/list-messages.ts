import { readList, toRecord } from "@/lib/messages/answer-steps/read-value";
import { getChatOwnedByUser } from "@/server/modules/chat/queries/get-chat-owned-by-user";
import {
  buildMessagePageQuery,
  type MessagePageArgs,
  type MessagePageRow,
} from "@/server/modules/chat/queries/list-messages-page";
import {
  type ActionState,
  resolveActionState,
} from "@/server/modules/integrations/action-view";
import { listActionsOfUser } from "@/server/modules/integrations/queries/actions";

export type ListMessagesResult =
  | {
      status: "ok";
      messages: MessagePageRow[];
      /** A next page exists; it starts after the last of `messages`. */
      hasMore: boolean;
      /** By id; an action the parts name and this lacks is no longer kept. */
      actionStates: Map<string, ActionState>;
    }
  /** No such chat, or it is another user's: one answer for both. */
  | { status: "chat_not_found" };

const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

/** The ids of the changes the calls of these messages proposed. */
const getActionIds = (rows: MessagePageRow[]): string[] => {
  const ids = rows
    .flatMap((row) => readList(row.parts))
    .map(toRecord)
    .filter((part) => part.type === "tool-callIntegrationTool")
    .map((part) => toRecord(part.output).actionId)
    // Anything else would make the database refuse the whole query.
    .filter(
      (id): id is string => typeof id === "string" && UUID_PATTERN.test(id)
    );

  return [...new Set(ids)];
};

/** Read once for the page, and only when it names any; always the user's own. */
const readActionStates = async (
  userId: string,
  rows: MessagePageRow[]
): Promise<Map<string, ActionState>> => {
  const ids = getActionIds(rows);
  const actions = ids.length > 0 ? await listActionsOfUser(userId, ids) : [];

  return new Map(
    actions.map((action) => [action.id, resolveActionState(action)])
  );
};

/** One page of the messages of the user's chat, newest first. */
export const listMessages = async ({
  userId,
  ...page
}: MessagePageArgs & { userId: string }): Promise<ListMessagesResult> => {
  const chat = await getChatOwnedByUser({ chatId: page.chatId, userId });
  if (!chat) {
    return { status: "chat_not_found" };
  }

  const rows = await buildMessagePageQuery(page);

  const messages = rows.slice(0, page.limit);

  return {
    status: "ok",
    messages,
    hasMore: rows.length > page.limit,
    actionStates: await readActionStates(userId, messages),
  };
};
