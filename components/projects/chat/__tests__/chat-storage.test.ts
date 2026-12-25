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
