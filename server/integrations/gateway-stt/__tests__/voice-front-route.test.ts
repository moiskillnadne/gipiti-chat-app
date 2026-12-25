import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET } from "@/app/api/v1/voice-front/[version]/ai/transcription-model/route";

const upgradeWebSocket = vi.hoisted(() => vi.fn());

vi.mock("@vercel/functions", () => ({ upgradeWebSocket }));

const MODEL = "microsoft/mai-transcribe-2-streaming";

const call = (headers: Record<string, string>): Promise<Response> =>
  GET(
    new Request(
      `https://gipiti.ru/api/v1/voice-front/v4/ai/transcription-model?ai-model-id=${MODEL}`,
      { headers }
    ),
    { params: Promise.resolve({ version: "v4" }) }
  );

describe("GET /api/v1/voice-front/{version}/ai/transcription-model", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    upgradeWebSocket.mockResolvedValue(new Response(null, { status: 204 }));
  });

  it("answers 404 without the front header", async () => {
    const response = await call({ upgrade: "websocket" });

    expect(response.status).toBe(404);
    expect(upgradeWebSocket).not.toHaveBeenCalled();
  });

  it("answers 426 to a request that asks for no upgrade", async () => {
    const response = await call({ "x-gipiti-front": "1" });

    expect(response.status).toBe(426);
    expect(response.headers.get("upgrade")).toBe("websocket");
    expect(upgradeWebSocket).not.toHaveBeenCalled();
  });

  it("upgrades a WebSocket request", async () => {
    await call({ "x-gipiti-front": "1", upgrade: "WebSocket" });

    expect(upgradeWebSocket).toHaveBeenCalledTimes(1);
  });
});
