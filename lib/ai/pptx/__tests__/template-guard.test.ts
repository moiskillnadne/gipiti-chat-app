import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { TemplateTimeError } from "@/lib/ai/pptx/template-errors";
import {
  countQueuedUsers,
  createTemplateBudget,
  runForUser,
} from "@/lib/ai/pptx/template-guard";

describe("createTemplateBudget", () => {
  it("stops a task that outlasts the time", { timeout: 2000 }, async () => {
    const budget = createTemplateBudget(20);

    const task = budget(
      (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason));
        })
    );

    await expect(task).rejects.toBeInstanceOf(TemplateTimeError);
  });
});

describe("runForUser", () => {
  it("keeps nothing for a user whose tasks have ended", async () => {
    await Promise.allSettled([
      runForUser("a", () => Promise.resolve(1)),
      runForUser("a", () => Promise.reject(new Error("no"))),
      runForUser("b", () => Promise.resolve(2)),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(countQueuedUsers()).toBe(0);
  });
});
