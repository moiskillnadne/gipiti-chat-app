import { describe, expect, it, vi } from "vitest";

import { createChatStorage } from "@/components/projects/chat/chat-storage";
import { watchSend } from "@/components/projects/chat/watch-send";

const createPorts = (isFound = false) => ({
  findIsStored: vi.fn(() => Promise.resolve(isFound)),
  onStored: vi.fn(),
});

describe("whether the server has the chat", () => {
  it("is a draft until a send, and a draft is not stored", async () => {
    const storage = createChatStorage(false, createPorts());

    expect(storage.getStatus()).toBe("draft");
    await expect(storage.whenStored()).resolves.toBe(false);
  });

  it("makes a wait last until the send is accepted", async () => {
    const ports = createPorts();
    const storage = createChatStorage(false, ports);
    storage.sendStarted();
    const waited = storage.whenStored();

    storage.sendAccepted();

    await expect(waited).resolves.toBe(true);
    expect(ports.onStored).toHaveBeenCalledTimes(1);
  });

  it("reports a stored chat once, and never one that was stored before", () => {
    const ports = createPorts();
    const storage = createChatStorage(true, ports);

    storage.sendStarted();
    storage.sendAccepted();
    storage.sendAccepted();

    expect(ports.onStored).not.toHaveBeenCalled();
  });

  it("asks the server after a failed send and takes a saved chat as stored", async () => {
    const ports = createPorts(true);
    const storage = createChatStorage(false, ports);
    storage.sendStarted();
    const waited = storage.whenStored();

    await storage.sendFailed();

    await expect(waited).resolves.toBe(true);
    expect(storage.getStatus()).toBe("stored");
  });

  it("does not let an old check answer for a send made meanwhile", async () => {
    let finishCheck: (isFound: boolean) => void = vi.fn();
    const ports = createPorts();
    ports.findIsStored.mockImplementationOnce(
      () =>
        new Promise<boolean>((resolve) => {
          finishCheck = resolve;
        })
    );
    const storage = createChatStorage(false, ports);
    storage.sendStarted();
    const checked = storage.sendFailed();
    storage.sendStarted();
    const waited = storage.whenStored();

    finishCheck(false);
    await checked;
    expect(storage.getStatus()).toBe("sending");
    storage.sendAccepted();

    await expect(waited).resolves.toBe(true);
  });

  it.each([
    { isFound: true, status: "stored" },
    { isFound: false, status: "unsure" },
  ])(
    "after Stop before the headers is $status when found is $isFound",
    async ({ isFound, status }) => {
      const storage = createChatStorage(false, createPorts(isFound));
      storage.sendStarted();
      const stopped = watchSend(
        () => Promise.reject(new DOMException("stopped", "AbortError")),
        storage
      )("/api/chat", { method: "POST" });

      await expect(stopped).rejects.toThrow("stopped");
      await expect(storage.whenStored()).resolves.toBe(isFound);
      expect(storage.getStatus()).toBe(status);
    }
  );

  it("asks again later when the server did not have the chat yet", async () => {
    const ports = createPorts(false);
    const storage = createChatStorage(false, ports);
    storage.sendStarted();
    await storage.sendFailed();
    expect(storage.getStatus()).toBe("unsure");

    ports.findIsStored.mockResolvedValueOnce(true);

    await expect(storage.whenStored()).resolves.toBe(true);
    expect(ports.onStored).toHaveBeenCalledTimes(1);
  });
});

describe("watching the chat's POST", () => {
  const createWatcher = () => ({
    sendAccepted: vi.fn(),
    sendFailed: vi.fn(() => Promise.resolve()),
  });

  it("tells an answered send apart from a refused one", async () => {
    const watcher = createWatcher();
    await watchSend(() => Promise.resolve(new Response()), watcher)(
      "/api/chat",
      { method: "POST" }
    );
    const refused = watchSend(
      () => Promise.reject(new Error("refused")),
      watcher
    )("/api/chat", { method: "POST" });

    await expect(refused).rejects.toThrow("refused");
    expect(watcher.sendAccepted).toHaveBeenCalledTimes(1);
    expect(watcher.sendFailed).toHaveBeenCalledTimes(1);
  });

  it("ignores a resumed stream", async () => {
    const watcher = createWatcher();

    await watchSend(
      () => Promise.resolve(new Response()),
      watcher
    )("/api/chat/c1/stream");

    expect(watcher.sendAccepted).not.toHaveBeenCalled();
  });
});
