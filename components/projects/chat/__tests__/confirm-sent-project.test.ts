import { describe, expect, it, vi } from "vitest";

import { confirmSentProject } from "@/components/projects/chat/confirm-sent-project";

const createPorts = (projectId: string | null, isMoved = false) => ({
  readProjectId: vi.fn(() => Promise.resolve(projectId)),
  hasMove: vi.fn(() => isMoved),
  adopt: vi.fn(),
  countStarted: vi.fn(),
});

describe("the project the server gave a new chat", () => {
  it("is taken by the page and counted", async () => {
    const ports = createPorts("p1");

    await confirmSentProject(ports);

    expect(ports.adopt).toHaveBeenCalledWith("p1");
    expect(ports.countStarted).toHaveBeenCalledTimes(1);
  });

  it("takes the project away when the server gave none", async () => {
    const ports = createPorts(null);

    await confirmSentProject(ports);

    expect(ports.adopt).toHaveBeenCalledWith(null);
    expect(ports.countStarted).not.toHaveBeenCalled();
  });

  it("leaves the page to a move made meanwhile", async () => {
    const ports = createPorts("p1", true);

    await confirmSentProject(ports);

    expect(ports.adopt).not.toHaveBeenCalled();
    expect(ports.countStarted).toHaveBeenCalledTimes(1);
  });

  it("changes nothing when the chat cannot be read", async () => {
    const ports = createPorts("p1");
    ports.readProjectId.mockRejectedValueOnce(new Error("offline"));

    await confirmSentProject(ports);

    expect(ports.adopt).not.toHaveBeenCalled();
    expect(ports.countStarted).not.toHaveBeenCalled();
  });
});
