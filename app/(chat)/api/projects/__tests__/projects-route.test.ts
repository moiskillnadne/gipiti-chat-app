import { beforeEach, describe, expect, it, vi } from "vitest";

import { PATCH, POST } from "@/app/(chat)/api/projects/route";
import { createProject } from "@/server/modules/projects/queries/create-project";
import { updateProject } from "@/server/modules/projects/queries/update-project";

vi.mock("server-only", () => ({}));
vi.mock("@/server/http/legacy-hit", () => ({ recordLegacyHit: vi.fn() }));
vi.mock("@/server/modules/auth/next-auth", () => ({
  auth: async () => ({ user: { id: "u1" } }),
}));
vi.mock("@/server/modules/projects/queries/create-project", () => ({
  createProject: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/update-project", () => ({
  updateProject: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/delete-project", () => ({
  deleteProject: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/get-projects-by-user-id", () => ({
  getProjectsByUserId: vi.fn(),
}));

const request = (method: string, body: unknown): Request =>
  new Request("http://localhost/api/projects", {
    method,
    body: JSON.stringify(body),
  });

const entries = (count: number): string[] =>
  Array.from({ length: count }, () => "Answer briefly.");

const PROJECT_ID = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(createProject).mockResolvedValue({ id: PROJECT_ID } as never);
  vi.mocked(updateProject).mockResolvedValue({ id: PROJECT_ID } as never);
});

describe("the context entries of /api/projects", () => {
  it("creates a project with 20 entries", async () => {
    const response = await POST(
      request("POST", { name: "Work", contextEntries: entries(20) })
    );

    expect(response.status).toBe(201);
    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({ contextEntries: entries(20) })
    );
  });

  it("refuses 21 entries on create", async () => {
    const response = await POST(
      request("POST", { name: "Work", contextEntries: entries(21) })
    );

    expect(response.status).toBe(400);
    expect(createProject).not.toHaveBeenCalled();
  });

  it("refuses 21 entries on update", async () => {
    const response = await PATCH(
      request("PATCH", { id: PROJECT_ID, contextEntries: entries(21) })
    );

    expect(response.status).toBe(400);
    expect(updateProject).not.toHaveBeenCalled();
  });

  it("leaves the entries alone when an update has none", async () => {
    const response = await PATCH(
      request("PATCH", { id: PROJECT_ID, name: "Home" })
    );

    expect(response.status).toBe(200);
    expect(updateProject).toHaveBeenCalledWith(
      expect.objectContaining({ contextEntries: undefined })
    );
  });
});
