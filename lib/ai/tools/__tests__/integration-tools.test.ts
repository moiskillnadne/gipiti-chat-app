import { beforeEach, describe, expect, it, vi } from "vitest";
import { integrationTools } from "@/lib/ai/tools/integration-tools";
import { callIntegrationTool } from "@/server/modules/integrations/call-tool";
import { MAX_INTEGRATION_CALLS_PER_TURN } from "@/server/modules/integrations/integration-config";
import { IntegrationError } from "@/server/modules/integrations/integration-error";

vi.mock("@/server/modules/integrations/find-tools", () => ({
  findTools: vi.fn(),
}));
vi.mock("@/server/modules/integrations/call-tool", () => ({
  callIntegrationTool: vi.fn(),
}));

type Execute = (
  input: Record<string, unknown>,
  options: object
) => Promise<Record<string, unknown>>;

const onPrivateData = vi.fn();

const buildCall = (): Execute => {
  const { callIntegrationTool: tool } = integrationTools({
    userId: "user-1",
    chatId: "chat-1",
    integrations: [
      { provider: "gmail", name: "Gmail", modelHint: "the user's email" },
    ],
    onPrivateData,
  });

  return tool.execute as unknown as Execute;
};

const INPUT = {
  service: "gmail",
  tool: "get_thread",
  argumentsJson: '{"id":1}',
};

describe("callIntegrationTool", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(callIntegrationTool).mockResolvedValue({
      kind: "result",
      result: { isError: false, text: "a letter" },
    });
  });

  it("passes the arguments on, and marks the turn as private first", async () => {
    const output = await buildCall()(INPUT, {});

    expect(output).toEqual({ result: "a letter" });
    expect(callIntegrationTool).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "user-1",
        chatId: "chat-1",
        provider: "gmail",
        toolName: "get_thread",
        toolArguments: { id: 1 },
      })
    );
    expect(onPrivateData.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(callIntegrationTool).mock.invocationCallOrder[0] ?? 0
    );
  });

  it.each(["[1]", '"text"', "{broken"])(
    "asks to correct arguments that are not an object: %s",
    async (argumentsJson) => {
      const output = await buildCall()({ ...INPUT, argumentsJson }, {});

      expect(output.error).toContain("not a JSON object");
      expect(callIntegrationTool).not.toHaveBeenCalled();
    }
  );

  it("says that a change waits for the user", async () => {
    vi.mocked(callIntegrationTool).mockResolvedValue({
      kind: "awaiting_confirmation",
      actionId: "action-1",
    });

    expect(await buildCall()(INPUT, {})).toEqual({
      status: "awaiting_confirmation",
      actionId: "action-1",
    });
  });

  it("sends the user to the page when the access has ended", async () => {
    vi.mocked(callIntegrationTool).mockRejectedValue(
      new IntegrationError("needs_reauth")
    );

    const output = await buildCall()(INPUT, {});

    expect(output).toMatchObject({ code: "needs_reauth" });
    expect(output.error).toContain("/account/integrations");
  });

  it("stops at the limit, for parallel calls too", async () => {
    const call = buildCall();

    const outputs = await Promise.all(
      Array.from({ length: MAX_INTEGRATION_CALLS_PER_TURN + 2 }, () =>
        call(INPUT, {})
      )
    );

    expect(outputs.filter(({ error }) => error)).toHaveLength(2);
    expect(callIntegrationTool).toHaveBeenCalledTimes(
      MAX_INTEGRATION_CALLS_PER_TURN
    );
  });
});
