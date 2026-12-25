import { put } from "@vercel/blob";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/(chat)/api/projects/[id]/files/route";
import { scheduleProjectFileText } from "@/server/http/schedule-project-file-text";
import { createProjectFile } from "@/server/modules/projects/queries/create-project-file";
import { getProjectFiles } from "@/server/modules/projects/queries/get-project-files";

vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ put: vi.fn() }));
vi.mock("@/server/http/legacy-hit", () => ({ recordLegacyHit: vi.fn() }));
vi.mock("@/server/http/schedule-project-file-text", () => ({
  scheduleProjectFileText: vi.fn(),
}));
vi.mock("@/server/modules/auth/next-auth", () => ({
  auth: async () => ({ user: { id: "u1" } }),
}));
vi.mock("@/server/modules/projects/queries/get-project-by-id", () => ({
  getProjectById: async () => ({ id: "p1", userId: "u1" }),
}));
vi.mock("@/server/modules/projects/queries/get-project-files", () => ({
  getProjectFiles: vi.fn(),
}));
vi.mock("@/server/modules/projects/queries/create-project-file", () => ({
  createProjectFile: vi.fn(),
}));

const post = (name: string, type: string): Promise<Response> => {
  const body = new FormData();
  body.set("file", new File(["text"], name, { type }));
  return POST(new Request("http://localhost/api", { method: "POST", body }), {
    params: Promise.resolve({ id: "p1" }),
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getProjectFiles).mockResolvedValue([]);
  vi.mocked(put).mockResolvedValue({ url: "u", pathname: "p" } as never);
  vi.mocked(createProjectFile).mockResolvedValue({ id: "f1" } as never);
});

describe("POST /api/projects/[id]/files", () => {
  it("adds a file and reads its text", async () => {
    const response = await post("notes.txt", "text/plain");

    expect(response.status).toBe(201);
    expect(scheduleProjectFileText).toHaveBeenCalledExactlyOnceWith({
      id: "f1",
    });
  });

  it("refuses a 51st file before storing it", async () => {
    vi.mocked(getProjectFiles).mockResolvedValue(
      Array.from({ length: 50 }) as never
    );

    const response = await post("notes.txt", "text/plain");

    expect(response.status).toBe(409);
    expect(await response.json()).toHaveProperty("error");
    expect(put).not.toHaveBeenCalled();
  });

  it("refuses the old .doc format", async () => {
    const response = await post("old.doc", "application/msword");

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });
});
