import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkProjectsRedesignFlag } from "@/app/(chat)/projects/_lib/check-projects-redesign-flag";

const flagMocks = vi.hoisted(() => ({ isProjectsRedesignEnabled: vi.fn() }));

vi.mock("@/server/flags", () => flagMocks);

describe("checkProjectsRedesignFlag", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockReturnValue(undefined);
  });

  it.each([true, false])("returns the flag value %s", async (value) => {
    flagMocks.isProjectsRedesignEnabled.mockResolvedValue(value);

    await expect(checkProjectsRedesignFlag()).resolves.toBe(value);
  });

  it("counts a flag that cannot be read as off and logs it", async () => {
    flagMocks.isProjectsRedesignEnabled.mockRejectedValue(new Error("down"));

    await expect(checkProjectsRedesignFlag()).resolves.toBe(false);
    expect(console.error).toHaveBeenCalled();
  });
});
