import { describe, expect, it } from "vitest";

import { createTranslator } from "@/lib/i18n/format";
import ru from "@/messages/ru.json" with { type: "json" };
import { formatLastUsed } from "../last-used-text";

const t = createTranslator(ru as Record<string, unknown>, "apiKeys.lastUsed");

describe("formatLastUsed", () => {
  it.each([
    [{ kind: "never" }, "—"],
    [{ kind: "justNow" }, "только что"],
    [{ kind: "minutesAgo", count: 5 }, "5 мин назад"],
    [{ kind: "hoursAgo", count: 3 }, "3 ч назад"],
    [{ kind: "yesterday", time: "21:14" }, "вчера, 21:14"],
    [{ kind: "date", date: "1 дек" }, "1 дек"],
  ] as const)("words %j as %s", (lastUsed, expected) => {
    // Act
    const text = formatLastUsed(lastUsed, t, "—");

    // Assert
    expect(text).toBe(expected);
  });
});
