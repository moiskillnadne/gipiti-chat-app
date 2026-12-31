import { describe, expect, it, vi } from "vitest";

import { BALANCE_CUT_NOTICE_PART_ID as ID } from "@/app/(chat)/api/chat/_lib/balance-cut-notice";
import { toV1TurnStream } from "@/app/api/v1/chats/_lib/notice-stream";
import { getTranslations } from "@/lib/i18n/translate";

// The producer of the notice reads the database for the bonus offer.
vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: vi.fn(),
}));

const t = await getTranslations("chat");
const CUT = t("errors.answerCutByBalanceAssistant");
const EMPTY = t("errors.quotaExceededAssistant");

const event = (chunk: unknown): string => `data: ${JSON.stringify(chunk)}\n\n`;

const run = async (inputs: string[]): Promise<string> => {
  const source = new ReadableStream<string>({
    start(controller) {
      for (const input of inputs) {
        controller.enqueue(input);
      }
      controller.close();
    },
  });
  const reader = toV1TurnStream(source).getReader();
  let output = "";
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    output += next.value;
  }
  return output;
};

const noticeEvent = (kind: "empty" | "cut"): string =>
  event({
    type: "data-balanceNotice",
    data: { kind, isEmailBonusOffered: false },
  });

const appendMessage = (message: unknown): string =>
  event({
    type: "data-appendMessage",
    data: JSON.stringify(message),
    transient: true,
  });

const LIVE_NOTICE = [
  event({ type: "text-start", id: ID }),
  event({ type: "text-delta", id: ID, delta: CUT }),
  event({ type: "text-end", id: ID }),
];

describe("the turn stream of API v1", () => {
  const answer = event({ type: "text-delta", id: "0", delta: "Half" });
  const finish = event({ type: "finish" });
  const done = "data: [DONE]\n\n";

  it("answers a data part for the cut notice", async () => {
    const output = await run([answer, ...LIVE_NOTICE, finish, done]);

    expect(output).toBe(`${answer}${noticeEvent("cut")}${finish}${done}`);
  });

  it("does so for a resumed stream joined and split anywhere", async () => {
    const all = [answer, ...LIVE_NOTICE, finish].join("");
    const middle = all.indexOf("text-start") + 3;

    const output = await run([all.slice(0, middle), all.slice(middle)]);

    expect(output).toBe(`${answer}${noticeEvent("cut")}${finish}`);
  });

  it("replaces the notice of an appended message and nothing else", async () => {
    const stored = {
      id: "m",
      role: "assistant",
      parts: [{ type: "text", text: EMPTY }],
      metadata: { createdAt: "2027-03-01T10:00:00Z" },
    };
    const other = appendMessage({
      ...stored,
      parts: [{ type: "text", text: "Hello" }],
    });

    const output = await run([appendMessage(stored), other]);

    expect(output).toBe(
      `${appendMessage({
        ...stored,
        parts: [JSON.parse(noticeEvent("empty").slice(6))],
      })}${other}`
    );
    expect(output).not.toContain("/account");
  });

  // The app answers a proposed change by this id (`docs/api-v1-chat-turn.md`).
  it("keeps the id of a proposed change, live and in an appended message", async () => {
    const actionId = "0f8fad5b-d9cb-469f-a165-70867728950e";
    const result = { status: "awaiting_confirmation", actionId };
    const live = event({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: result,
    });
    const stored = appendMessage({
      id: "m",
      role: "assistant",
      parts: [
        {
          type: "tool-callIntegrationTool",
          toolCallId: "call-1",
          state: "output-available",
          output: result,
        },
      ],
      metadata: { createdAt: "2027-03-01T10:00:00Z" },
    });

    const output = await run([live, stored]);

    expect(output).toBe(`${live}${stored}`);
  });

  it("passes on what it does not rewrite, an unfinished end too", async () => {
    expect(await run([answer, "data: {"])).toBe(`${answer}data: {`);
  });
});
