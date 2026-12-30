import type { UIMessageChunk } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { appendBalanceCutNotice } from "@/app/(chat)/api/chat/_lib/balance-cut-notice";
import { formatEmailBonusAmount } from "@/lib/billing/email-bonus-offer";

const mocks = vi.hoisted(() => ({ canGetEmailBonus: vi.fn() }));

vi.mock("@/server/modules/billing/can-get-email-bonus", () => ({
  canGetEmailBonus: mocks.canGetEmailBonus,
}));

/** The text written into a stream that ends with `finishReason`. */
const readNotice = async (
  finishReason: "length" | "stop",
  wasCapped: boolean
): Promise<string> => {
  const source = new ReadableStream<UIMessageChunk>({
    start(controller) {
      controller.enqueue({ type: "finish", finishReason });
      controller.close();
    },
  });
  const reader = appendBalanceCutNotice(
    source,
    () => wasCapped,
    "user-1"
  ).getReader();

  let text = "";
  let result = await reader.read();
  while (!result.done) {
    if (result.value.type === "text-delta") {
      text += result.value.delta;
    }
    result = await reader.read();
  }
  return text;
};

describe("appendBalanceCutNotice", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("asks for a top-up when no bonus can be offered", async () => {
    mocks.canGetEmailBonus.mockResolvedValue(false);

    const text = await readNotice("length", true);

    expect(text).toContain("[пополните баланс](/account)");
    expect(text).not.toContain("почту");
  });

  it("offers the email bonus beside the top-up", async () => {
    mocks.canGetEmailBonus.mockResolvedValue(true);

    const text = await readNotice("length", true);

    expect(mocks.canGetEmailBonus).toHaveBeenCalledWith("user-1");
    expect(text).toContain("[Подтвердите почту](/account)");
    expect(text).toContain(formatEmailBonusAmount());
  });

  it.each([
    ["stop", true],
    ["length", false],
  ] as const)(
    "looks nothing up for an answer not cut (%s, capped: %s)",
    async (finishReason, wasCapped) => {
      const text = await readNotice(finishReason, wasCapped);

      expect(text).toBe("");
      expect(mocks.canGetEmailBonus).not.toHaveBeenCalled();
    }
  );
});
