import { describe, expect, it } from "vitest";
import { formatMessage } from "@/lib/i18n/format";
import ru from "@/messages/ru.json" with { type: "json" };
import { ANSWER_STEPS_MESSAGE_KEYS } from "../message-keys";

const messages: Record<string, Record<string, string>> = ru.chat.answerSteps;

const read = (path: string): string => {
  const [group, name] = path.split(".");
  return messages[group][name];
};

describe("chat.answerSteps messages", () => {
  it("has a text for every key and a key for every text", () => {
    const textKeys = Object.entries(messages).flatMap(([group, texts]) =>
      Object.keys(texts).map((name) => `${group}.${name}`)
    );

    expect(textKeys.sort()).toEqual([...ANSWER_STEPS_MESSAGE_KEYS].sort());
  });

  it.each([
    [1, "Искал в интернете · 1 сайт"],
    [2, "Искал в интернете · 2 сайта"],
    [6, "Искал в интернете · 6 сайтов"],
    [21, "Искал в интернете · 21 сайт"],
  ])("counts %i sites in Russian", (count, expected) => {
    expect(formatMessage(read("outcome.searchedSites"), { count })).toBe(
      expected
    );
  });

  it("keeps free text untouched beside a plural", () => {
    const text = formatMessage(read("group.sameFile"), {
      name: "отчёт #1.txt",
      count: 3,
    });

    expect(text).toBe("Читал файл «отчёт #1.txt» 3 раза");
  });
});
