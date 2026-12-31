import { convertToModelMessages } from "ai";
import { describe, expect, it } from "vitest";
import {
  getHasAnswerArrived,
  getLineActivity,
} from "@/components/answer-steps/get-line-state";
import { canRetryAnswer } from "@/components/chat-retry";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";
import { getTranslations } from "@/lib/i18n/translate";
import { groupToolRuns } from "@/lib/messages/group-tool-runs";
import type { ChatMessage } from "@/lib/types";
import { toMessageDto } from "@/server/api/v1/_mappers/message";
import {
  LEGACY_CUT_NOTICES_BEFORE,
  readCurrentCutNotice,
  replaceBalanceNotice,
  toBalanceNoticePart,
} from "@/server/api/v1/_mappers/message-balance-notice";

const BEFORE = new Date("2026-12-01T00:00:00Z");
const AFTER = new Date(LEGACY_CUT_NOTICES_BEFORE.getTime() + 1);

const t = await getTranslations("chat");
const AMOUNT = { amount: formatEmailBonusAmount() };

const EMPTY = t("errors.quotaExceededAssistant");
const EMPTY_BONUS = t("errors.quotaExceededEmailBonusAssistant", AMOUNT);
const CUT = t("errors.answerCutByBalanceAssistant");
const CUT_BONUS = t("errors.answerCutByBalanceEmailBonusAssistant", AMOUNT);

const text = (value: string) => ({ type: "text" as const, text: value });

const notice = (kind: "empty" | "cut", isEmailBonusOffered = false) =>
  toBalanceNoticePart({ kind, isEmailBonusOffered });

const replace = (
  parts: unknown[],
  {
    role = "assistant",
    modelId = null as string | null,
    createdAt = BEFORE,
  } = {}
) => replaceBalanceNotice(parts, { role, modelId, createdAt });

describe("the balance notice of a stored message", () => {
  // Fails when a wording of `messages/ru.json` changes: add the new text to
  // `WORDINGS` and keep the old one.
  it.each([
    [EMPTY, false],
    [EMPTY_BONUS, true],
  ])("knows today's notice of an empty balance: %s", (value, isOffered) => {
    expect(replace([text(value)], { createdAt: AFTER })).toEqual([
      notice("empty", isOffered),
    ]);
  });

  it.each([
    [CUT, false],
    [CUT_BONUS, true],
  ])("knows a cut notice stored without its part: %s", (value, isOffered) => {
    const parts = [text("Half an ans"), text(value)];

    expect(replace(parts, { modelId: "gpt-5" })).toEqual([
      parts[0],
      notice("cut", isOffered),
    ]);
  });

  it("drops the text beside the stored part", () => {
    const parts = [
      text("Half"),
      text("any wording"),
      { type: "data-usage" },
      notice("cut"),
    ];

    expect(replace(parts, { createdAt: AFTER })).toEqual([
      parts[0],
      parts[2],
      parts[3],
    ]);
  });

  it.each([
    ["a user's message", [text(EMPTY)], { role: "user" }],
    ["an answer of a model", [text(EMPTY)], { modelId: "gpt-5" }],
    ["a longer message", [text("Note"), text(EMPTY)], {}],
    ["a quote inside an answer", [text(`It says: ${CUT}`)], {}],
    ["a cut sentence before more text", [text(CUT), text("So.")], {}],
    ["a new answer that is the sentence", [text(CUT)], { createdAt: AFTER }],
  ])("keeps the text of %s", (_, parts, context) => {
    expect(replace(parts, context)).toBe(parts);
  });

  it("is what API v1 answers in place of the text", () => {
    const { parts } = toMessageDto({
      id: "c1d2e3f4-a5b6-4c7d-8e9f-0a1b2c3d4e5f",
      role: "assistant",
      parts: [text(EMPTY_BONUS)],
      createdAt: AFTER,
      modelId: null,
    });

    expect(parts).toEqual([notice("empty", true)]);
  });

  it("is read from the text a cut answer gets today", async () => {
    expect(await readCurrentCutNotice(CUT)).toEqual(notice("cut").data);
    expect(await readCurrentCutNotice(CUT_BONUS)).toEqual(
      notice("cut", true).data
    );
    expect(await readCurrentCutNotice("Something else")).toBeNull();
  });
});

describe("the website with the stored part", () => {
  const stored: ChatMessage = {
    id: "a",
    role: "assistant",
    parts: [text("Half an answer"), text(CUT), notice("cut")],
  };
  const plain: ChatMessage = { ...stored, parts: stored.parts.slice(0, 2) };

  it("gives the model the same history", async () => {
    expect(await convertToModelMessages([stored])).toEqual(
      await convertToModelMessages([plain])
    );
  });

  it("draws the same answer", () => {
    // The message component draws nothing for a data part it does not name.
    expect(groupToolRuns(stored.parts).slice(0, -1)).toEqual(
      groupToolRuns(plain.parts)
    );
    expect(getHasAnswerArrived(stored)).toBe(getHasAnswerArrived(plain));
    expect(canRetryAnswer(stored, true)).toBe(canRetryAnswer(plain, true));
    for (const isLoading of [true, false]) {
      expect(
        getLineActivity({ parts: stored.parts, runParts: [], isLoading })
      ).toBe(getLineActivity({ parts: plain.parts, runParts: [], isLoading }));
    }
  });
});
