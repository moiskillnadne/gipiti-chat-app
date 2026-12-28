import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VoiceRun } from "@/components/composer/voice/voice-run";
import type { VoiceRunCallbacks } from "@/components/composer/voice/voice-run-executor";
import { loadAndExecuteVoiceRun } from "@/components/composer/voice/voice-run-loader";

const executeVoiceRun = vi.hoisted(() => vi.fn());

vi.mock("@/components/composer/voice/voice-run-executor", () => ({
  executeVoiceRun,
}));

const callbacks = {} as VoiceRunCallbacks;

describe("loadAndExecuteVoiceRun", () => {
  beforeEach(() => {
    executeVoiceRun.mockReset().mockResolvedValue(null);
  });

  it("runs the dictation with the downloaded executor", async () => {
    const run = { isStopping: false } as VoiceRun;

    await loadAndExecuteVoiceRun(run, callbacks);

    expect(executeVoiceRun).toHaveBeenCalledWith(run, callbacks);
  });

  it("does not open the microphone for a run cancelled during the download", async () => {
    const run = { isStopping: false } as VoiceRun;

    const result = loadAndExecuteVoiceRun(run, callbacks);
    run.isStopping = true;

    await expect(result).resolves.toBeNull();
    expect(executeVoiceRun).not.toHaveBeenCalled();
  });
});
