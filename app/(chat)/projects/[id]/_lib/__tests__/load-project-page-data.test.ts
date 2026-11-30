import { ORPCError } from "@orpc/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { loadProjectPageData } from "@/app/(chat)/projects/[id]/_lib/load-project-page-data";

const callerMocks = vi.hoisted(() => ({
  get: vi.fn(),
  listFiles: vi.fn(),
}));

class RedirectSignal extends Error {}
class NotFoundSignal extends Error {}

vi.mock("@/server/api/_kit/server-caller", () => ({
  createServerCaller: () => ({
    projects: {
      get: callerMocks.get,
      files: { list: callerMocks.listFiles },
    },
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: () => {
    throw new RedirectSignal("redirect");
  },
  notFound: () => {
    throw new NotFoundSignal("not found");
  },
}));

const PROJECT_ID = "12345678-1234-1234-1234-123456789012";

describe("loadProjectPageData", () => {
  beforeEach(() => {
    callerMocks.get.mockReset();
    callerMocks.listFiles.mockReset();
  });

  it("returns the project with its files", async () => {
    // Arrange
    callerMocks.get.mockResolvedValue({ id: PROJECT_ID, name: "Notes" });
    callerMocks.listFiles.mockResolvedValue({ items: [{ id: "file-1" }] });

    // Act
    const data = await loadProjectPageData(PROJECT_ID);

    // Assert
    expect(data).toEqual({
      project: { id: PROJECT_ID, name: "Notes" },
      files: [{ id: "file-1" }],
    });
  });

  it.each(["NOT_FOUND", "BAD_REQUEST"])(
    "shows the 404 page when the caller answers %s",
    async (code) => {
      // Arrange
      callerMocks.get.mockRejectedValue(new ORPCError(code));
      callerMocks.listFiles.mockResolvedValue({ items: [] });

      // Act
      const result = loadProjectPageData(PROJECT_ID);

      // Assert
      await expect(result).rejects.toBeInstanceOf(NotFoundSignal);
    }
  );

  it("sends a session that stopped counting to the login page", async () => {
    // Arrange
    callerMocks.get.mockRejectedValue(new ORPCError("UNAUTHORIZED"));
    callerMocks.listFiles.mockResolvedValue({ items: [] });

    // Act
    const result = loadProjectPageData(PROJECT_ID);

    // Assert
    await expect(result).rejects.toBeInstanceOf(RedirectSignal);
  });

  it("lets any other failure through", async () => {
    // Arrange
    const failure = new ORPCError("INTERNAL_SERVER_ERROR");
    callerMocks.get.mockRejectedValue(failure);
    callerMocks.listFiles.mockResolvedValue({ items: [] });

    // Act
    const result = loadProjectPageData(PROJECT_ID);

    // Assert
    await expect(result).rejects.toBe(failure);
  });
});
