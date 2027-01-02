import {
  type ChatSearchScope,
  type ChatSearchTarget,
  toChatSearchScope,
} from "@/server/modules/chat-search/types";
import type { SearchGate } from "./search-gate";

export type ChatSearchToolInput = {
  userId: string;
  chatId: string;
  /** The project the chat is bound to; null outside projects. */
  projectId: string | null;
  /** The user's setting: off, the tool stays in the set and refuses. */
  isEnabled: boolean;
  /** Absent: no limit. */
  gate?: SearchGate;
  /** Called once the tool has returned text of a past chat. */
  onPrivateData?: () => void;
};

export const toToolTarget = ({
  userId,
  chatId,
  projectId,
}: ChatSearchToolInput): {
  target: ChatSearchTarget;
  scope: ChatSearchScope;
} => ({
  target: { userId, projectId, currentChatId: chatId },
  scope: toChatSearchScope(projectId),
});
