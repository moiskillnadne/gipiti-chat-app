import { ORPCError } from "@orpc/client";
import { describe, expect, it } from "vitest";

import {
  type DeletionLetter,
  type DeletionLetterEvent,
  hasCodeStep,
  toDeletionLetter,
  toLetterEvent,
} from "../deletion-letter";

const apiError = (code: string, data?: unknown): ORPCError<string, unknown> =>
  new ORPCError(code, { data });

/**
 * Every state against every answer of «Получить код», «У меня уже есть код» and
 * a closing. A reload starts again from `none`. What the screen shows for a state:
 * - `none`: «Сначала отправим код», no boxes;
 * - `failed`: the same and «Письмо не отправилось», no boxes;
 * - `sent`: «Мы отправили код», boxes;
 * - `unknown`: «Если код у вас уже есть, введите его», boxes.
 */
const TABLE: [DeletionLetter, DeletionLetterEvent, DeletionLetter][] = [
  ["none", "sent", "sent"],
  ["none", "send_failed", "failed"],
  ["none", "wait", "unknown"],
  ["none", "refused", "unknown"],
  ["none", "lost", "unknown"],
  ["none", "closed", "none"],
  ["none", "have_code", "unknown"],
  ["sent", "sent", "sent"],
  ["sent", "send_failed", "unknown"],
  ["sent", "wait", "sent"],
  ["sent", "refused", "unknown"],
  ["sent", "lost", "unknown"],
  ["sent", "closed", "sent"],
  ["sent", "have_code", "sent"],
  ["failed", "sent", "sent"],
  ["failed", "send_failed", "failed"],
  ["failed", "wait", "failed"],
  ["failed", "refused", "failed"],
  ["failed", "lost", "unknown"],
  ["failed", "closed", "none"],
  ["failed", "have_code", "unknown"],
  ["unknown", "sent", "sent"],
  ["unknown", "send_failed", "unknown"],
  ["unknown", "wait", "unknown"],
  ["unknown", "refused", "unknown"],
  ["unknown", "lost", "unknown"],
  ["unknown", "closed", "unknown"],
  ["unknown", "have_code", "unknown"],
];

describe("deletion letter", () => {
  it.each(TABLE)("%s, then %s: %s", (before, event, expected) => {
    expect(toDeletionLetter(before, event)).toBe(expected);
  });

  it.each([
    ["none", false],
    ["failed", false],
    ["sent", true],
    ["unknown", true],
  ] as const)("shows boxes for %s: %s", (letter, expected) => {
    expect(hasCodeStep(letter)).toBe(expected);
  });

  it.each([
    [apiError("SERVICE_UNAVAILABLE"), "send_failed"],
    [apiError("TOO_MANY_REQUESTS", { retryAfterSeconds: 40 }), "wait"],
    [apiError("TOO_MANY_REQUESTS"), "refused"],
    [new TypeError("fetch failed"), "lost"],
    [apiError("INTERNAL_SERVER_ERROR"), "lost"],
    [apiError("GATEWAY_TIMEOUT"), "lost"],
    [apiError("BAD_GATEWAY"), "lost"],
    [apiError("UNAUTHORIZED"), null],
    [apiError("FORBIDDEN"), null],
    [apiError("CONFLICT"), null],
    [apiError("BAD_REQUEST"), null],
  ])("reads %o as %s", (error, expected) => {
    expect(toLetterEvent(error)).toBe(expected);
  });
});
