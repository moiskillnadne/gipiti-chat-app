import { requireAuth } from "@/server/api/_kit/middleware";
import { decodeCursor, encodeCursor } from "@/server/api/_kit/pagination";
import { toChatDto } from "@/server/api/v1/_mappers/chat";
import { toMessageDto } from "@/server/api/v1/_mappers/message";
import { v1 } from "@/server/api/v1/implementer";
import { scheduleMovedChatMemoryPass } from "@/server/http/schedule-memory-pass";
import { deleteAllChatsForUser } from "@/server/modules/chat/delete-all-chats";
import { deleteChatForUser } from "@/server/modules/chat/delete-chat";
import { getChat } from "@/server/modules/chat/get-chat";
import { listChatVotes } from "@/server/modules/chat/list-chat-votes";
import { listChats } from "@/server/modules/chat/list-chats";
import { listMessages } from "@/server/modules/chat/list-messages";
import { moveChat } from "@/server/modules/chat/move-chat";
import { removeMessagesFrom } from "@/server/modules/chat/remove-messages-from";
import { setMessageVote } from "@/server/modules/chat/set-message-vote";
import { reportMessage } from "@/server/modules/message-reports/report-message";

export const chatsRouter = {
  list: v1.chats.list
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const decoded =
        input.cursor === undefined ? null : decodeCursor(input.cursor);
      if (decoded?.status === "invalid") {
        throw errors.BAD_REQUEST({ data: { reason: "invalid_cursor" } });
      }

      const page = await listChats({
        userId: context.principal.userId,
        limit: input.limit,
        after: decoded?.position ?? null,
        titleQuery: input.query,
        isInProjectOnly: input.inProject === "true",
      });
      const lastChat = page.chats.at(-1);

      return {
        items: page.chats.map(toChatDto),
        nextCursor:
          page.hasMore && lastChat
            ? encodeCursor({
                createdAt: lastChat.createdAtText,
                id: lastChat.id,
              })
            : null,
      };
    }),

  get: v1.chats.get
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await getChat({
        userId: context.principal.userId,
        chatId: input.chatId,
      });

      switch (result.status) {
        case "ok":
          return toChatDto(result.chat);
        case "chat_not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  update: v1.chats.update
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await moveChat({
        userId: context.principal.userId,
        chatId: input.chatId,
        projectId: input.projectId,
        title: input.title,
      });

      switch (result.status) {
        case "ok":
          if (result.hasChangedProject) {
            scheduleMovedChatMemoryPass({
              userId: context.principal.userId,
              chatId: result.chat.id,
            });
          }
          return toChatDto(result.chat);
        // One answer for a missing chat and a missing project.
        case "chat_not_found":
        case "project_not_found":
          throw errors.NOT_FOUND();
        case "project_archived":
          throw errors.CONFLICT({ data: { reason: "project_archived" } });
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  remove: v1.chats.remove
    .use(requireAuth)
    .handler(async ({ input, context, errors }) => {
      const result = await deleteChatForUser({
        userId: context.principal.userId,
        chatId: input.chatId,
      });

      switch (result.status) {
        case "deleted":
          return;
        case "chat_not_found":
          throw errors.NOT_FOUND();
        default: {
          const unhandled: never = result;
          throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
        }
      }
    }),

  removeAll: v1.chats.removeAll
    .use(requireAuth)
    .handler(async ({ context }) => {
      // `confirm=true` was checked by the input schema.
      await deleteAllChatsForUser({ userId: context.principal.userId });
    }),

  votes: {
    list: v1.chats.votes.list
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await listChatVotes({
          userId: context.principal.userId,
          chatId: input.chatId,
        });

        switch (result.status) {
          case "ok":
            return { items: result.votes };
          case "chat_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    set: v1.chats.votes.set
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await setMessageVote({
          userId: context.principal.userId,
          chatId: input.chatId,
          messageId: input.messageId,
          isUpvoted: input.isUpvoted,
        });

        switch (result.status) {
          case "voted":
            return;
          // One answer for a missing chat, another user's chat and a message
          // that is not in the chat.
          case "chat_not_found":
          case "message_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),
  },

  messages: {
    list: v1.chats.messages.list
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const decoded =
          input.cursor === undefined ? null : decodeCursor(input.cursor);
        if (decoded?.status === "invalid") {
          throw errors.BAD_REQUEST({ data: { reason: "invalid_cursor" } });
        }

        const result = await listMessages({
          userId: context.principal.userId,
          chatId: input.chatId,
          limit: input.limit,
          after: decoded?.position ?? null,
        });

        switch (result.status) {
          case "ok": {
            const last = result.messages.at(-1);

            return {
              items: result.messages.map((row) =>
                toMessageDto(row, result.actionStates)
              ),
              nextCursor:
                result.hasMore && last
                  ? encodeCursor({
                      createdAt: last.createdAtText,
                      id: last.id,
                    })
                  : null,
            };
          }
          case "chat_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    removeFrom: v1.chats.messages.removeFrom
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await removeMessagesFrom({
          userId: context.principal.userId,
          chatId: input.params.chatId,
          messageId: input.query.fromMessageId,
        });

        switch (result.status) {
          case "removed":
            return;
          case "chat_not_found":
            throw errors.NOT_FOUND();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),

    report: v1.chats.messages.report
      .use(requireAuth)
      .handler(async ({ input, context, errors }) => {
        const result = await reportMessage({
          userId: context.principal.userId,
          chatId: input.chatId,
          messageId: input.messageId,
          reason: input.reason,
          comment: input.comment,
        });

        switch (result.status) {
          case "reported":
            return;
          case "message_not_found":
            throw errors.NOT_FOUND();
          case "rate_limited":
            throw errors.TOO_MANY_REQUESTS();
          default: {
            const unhandled: never = result;
            throw new Error(`Unhandled result: ${JSON.stringify(unhandled)}`);
          }
        }
      }),
  },
};
