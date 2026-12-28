import server from "../../messages/ru.server.json" with { type: "json" };
import { messages } from "./dictionary";
import type { MessageDictionary } from "./format";

/**
 * Every message: the shipped dictionary plus `messages/ru.server.json`, the
 * long texts only the server renders (the legal documents and the API docs).
 * Never import this from a client component: it would put them back into the
 * browser's bundle.
 */
const mergeDictionaries = (
  base: MessageDictionary,
  extra: MessageDictionary
): MessageDictionary => {
  const merged: MessageDictionary = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    const existing = merged[key];
    merged[key] =
      typeof existing === "object" && typeof value === "object"
        ? mergeDictionaries(
            existing as MessageDictionary,
            value as MessageDictionary
          )
        : value;
  }

  return merged;
};

export const serverMessages = mergeDictionaries(messages, server);
