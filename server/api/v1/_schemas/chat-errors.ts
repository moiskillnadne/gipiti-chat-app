import {
  chatConflictDataSchema,
  chatListBadRequestDataSchema,
} from "@/server/api/v1/_schemas/chat";

/** The error of a chat page that says why in `data.reason`. */
export const chatListBadRequestWithReason = {
  BAD_REQUEST: {
    status: 400,
    message: "The request cannot be accepted.",
    data: chatListBadRequestDataSchema,
  },
} as const;

/** The error of `PATCH /chats/{chatId}` that says why in `data.reason`. */
export const chatMoveConflictWithReason = {
  CONFLICT: {
    status: 409,
    message: "The project takes no more chats.",
    data: chatConflictDataSchema,
  },
} as const;
