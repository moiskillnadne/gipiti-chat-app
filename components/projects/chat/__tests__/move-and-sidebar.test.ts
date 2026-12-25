import { describe, expect, it, vi } from "vitest";

import type { ChatListDto, ProjectDto } from "@/client/shared/api/types";
import { createChatMover } from "@/components/projects/move/chat-mover";
import {
  applyMovedProject,
  getMoveDirection,
  recordMove,
  withChatProject,
} from "@/components/projects/move/move-cache";
import { buildSidebarProjects } from "@/components/projects/sidebar/sidebar-data";

const createPorts = () => {
  const shown: (string | null)[] = [];

  return {
    shown,
    ports: {
      update: vi.fn((_chatId: string, _projectId: string | null) =>
        Promise.resolve()
      ),
      show: vi.fn((_chatId: string, projectId: string | null) => {
        shown.push(projectId);
      }),
      forget: vi.fn(),
      onMoved: vi.fn(),
      onFailed: vi.fn(),
      onSettled: vi.fn(),
    },
  };
};

const move = { chatId: "c1", fromProjectId: "a", toProjectId: "b" };

describe("moving a chat between projects", () => {
  it("shows the move at once and keeps it when the server takes it", async () => {
    const { ports, shown } = createPorts();
    const moveChat = createChatMover(ports);

    const done = moveChat(move);
    expect(shown).toEqual(["b"]);
    await done;

    expect(ports.update).toHaveBeenCalledWith("c1", "b");
    expect(ports.onMoved).toHaveBeenCalledWith("a", "b");
    expect(shown.at(-1)).toBe("b");
    expect(ports.onSettled).toHaveBeenCalledTimes(1);
  });

  it("takes a refused move back", async () => {
    const { ports, shown } = createPorts();
    ports.update.mockRejectedValueOnce(new Error("archived"));

    await createChatMover(ports)(move);

    expect(shown).toEqual(["b", "a"]);
    expect(ports.onFailed).toHaveBeenCalledTimes(1);
    expect(ports.onMoved).not.toHaveBeenCalled();
  });

  it("goes back to the last move the server took", async () => {
    const { ports, shown } = createPorts();
    ports.update
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("gone"));
    const moveChat = createChatMover(ports);

    await Promise.all([
      moveChat(move),
      moveChat({ chatId: "c1", fromProjectId: "b", toProjectId: "c" }),
    ]);

    expect(shown.at(-1)).toBe("b");
  });

  it("waits for a chat that is being sent before moving it", async () => {
    const { ports } = createPorts();
    let finishSend: (isStored: boolean) => void = vi.fn();
    const whenStored = () =>
      new Promise<boolean>((resolve) => {
        finishSend = resolve;
      });

    const done = createChatMover(ports)({ ...move, whenStored });
    await Promise.resolve();
    expect(ports.update).not.toHaveBeenCalled();
    finishSend(true);

    await expect(done).resolves.toEqual({ isStored: true });
    expect(ports.update).toHaveBeenCalledTimes(1);
  });

  it("leaves a chat the server never got to its page", async () => {
    const { ports } = createPorts();

    const outcome = await createChatMover(ports)({
      ...move,
      whenStored: () => Promise.resolve(false),
    });

    expect(outcome).toEqual({ isStored: false });
    expect(ports.update).not.toHaveBeenCalled();
    expect(ports.forget).toHaveBeenCalledWith("c1");
  });
});

describe("the history cache of a move", () => {
  const pages: ChatListDto[] = [
    {
      nextCursor: null,
      items: ["c1", "c2"].map((id) => ({
        id,
        title: id,
        createdAt: "2026-12-25T10:00:00.000Z",
        projectId: null,
        lastMessageAt: null,
      })),
    },
  ];

  it("changes the project of one chat only", () => {
    const next = withChatProject(pages, "c2", "p1");

    expect(next?.[0].items.map((chat) => chat.projectId)).toEqual([null, "p1"]);
    expect(pages[0].items[1].projectId).toBeNull();
  });

  it("names the direction of a move", () => {
    expect(getMoveDirection(null, "a")).toBe("in");
    expect(getMoveDirection("a", null)).toBe("out");
    expect(getMoveDirection("a", "b")).toBe("between");
    expect(getMoveDirection("a", "a")).toBeNull();
  });
});

describe("what a chat page shows after a move", () => {
  it("shows the move while the page holds an earlier project", () => {
    const first = recordMove(undefined, "a", "b");
    const second = recordMove(first, "b", "c");

    expect(applyMovedProject(first, "a")).toBe("b");
    expect(applyMovedProject(second, "a")).toBe("c");
    expect(applyMovedProject(second, "b")).toBe("c");
  });

  it("lets a newer project of the server win", () => {
    const moved = recordMove(undefined, "a", "b");

    expect(applyMovedProject(moved, "d")).toBe("d");
    expect(applyMovedProject(moved, null)).toBeNull();
    expect(applyMovedProject(undefined, "a")).toBe("a");
  });
});

describe("the projects of the sidebar", () => {
  const createProject = (id: string, isPinned: boolean): ProjectDto =>
    ({ id, name: id, pinned: isPinned }) as ProjectDto;
  const projects = [
    ...["1", "2", "3", "4", "5", "6"].map((id) => createProject(id, true)),
    createProject("loose", false),
  ];
  const idsOf = (openProjectId: string | null): string[] =>
    buildSidebarProjects(projects, openProjectId).rows.map(({ id }) => id);

  it("shows at most five pinned projects and says there are more", () => {
    expect(idsOf(null)).toEqual(["1", "2", "3", "4", "5"]);
    expect(buildSidebarProjects(projects, null).hasMore).toBe(true);
  });

  it("adds the open chat's project, pinned or not", () => {
    expect(idsOf("loose")).toEqual(["1", "2", "3", "4", "5", "loose"]);
    expect(idsOf("6")).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(idsOf("2")).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("is empty with nothing pinned and no open project", () => {
    const loose = [createProject("loose", false)];

    expect(buildSidebarProjects(loose, null).rows).toEqual([]);
    expect(buildSidebarProjects(loose, "loose").hasPinned).toBe(false);
  });
});
