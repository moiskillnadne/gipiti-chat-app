import { after } from "next/server";

import { isMemoryEnabledForUser } from "@/server/http/is-memory-enabled";
import { describeError } from "@/server/modules/memory/log-pass";
import { memoryOfChat } from "@/server/modules/memory/memory-of-chat";
import {
  scheduleMessagePass,
  scheduleMovedChatPass,
} from "@/server/modules/memory/schedule-pass";

const deps = { isEnabledForUser: isMemoryEnabledForUser };

/** Runs once the response is sent; a failure is logged and nothing more. */
const runAfter = (chatId: string, work: () => Promise<void>): void => {
  const report = (error: unknown): void => {
    console.warn("[memory] could not schedule a pass", {
      chatId,
      ...describeError(error),
    });
  };
  try {
    after(() => work().catch(report));
  } catch (error) {
    report(error);
  }
};

export const scheduleMessageMemoryPass = (input: {
  userId: string;
  chatId: string;
  projectId: string | null;
  messageAt: Date;
}): void => {
  if (memoryOfChat(input)) {
    runAfter(input.chatId, () => scheduleMessagePass(input, deps));
  }
};

export const scheduleMovedChatMemoryPass = (input: {
  userId: string;
  chatId: string;
}): void => {
  runAfter(input.chatId, () => scheduleMovedChatPass(input, deps));
};
