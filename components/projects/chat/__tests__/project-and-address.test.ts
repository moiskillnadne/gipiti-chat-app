import { describe, expect, it } from "vitest";

import {
  buildChatPath,
  getChatIdOfPath,
  isPathOfChat,
  withProjectParam,
} from "@/components/projects/chat/address";
import { buildProjectFields } from "@/components/projects/chat/request-fields";

describe("what a turn request says about the project", () => {
  it("sends projectId and nothing else", () => {
    expect(buildProjectFields("p1")).toEqual({ projectId: "p1" });
  });

  it("says nothing for a chat without a project", () => {
    expect(buildProjectFields(null)).toEqual({});
  });
});

describe("the address of a chat", () => {
  it("keeps the project of a chat that is not stored", () => {
    expect(buildChatPath("c1", "p1")).toBe("/chat/c1?project=p1");
    expect(buildChatPath("c1", null)).toBe("/chat/c1");
  });

  it("sets and drops the project without losing the rest of the query", () => {
    expect(withProjectParam("/chat?prefill=hi", "p1")).toBe(
      "/chat?prefill=hi&project=p1"
    );
    expect(withProjectParam("/chat/c1?project=p1", null)).toBe("/chat/c1");
    expect(withProjectParam("/chat/c1?project=p1", "p2")).toBe(
      "/chat/c1?project=p2"
    );
  });

  it("knows which pages are a chat's", () => {
    expect(isPathOfChat("/chat", "c1")).toBe(true);
    expect(isPathOfChat("/chat/c1", "c1")).toBe(true);
    expect(isPathOfChat("/chat/c2", "c1")).toBe(false);
    expect(isPathOfChat("/projects", "c1")).toBe(false);
  });

  it("reads a chat id from a chat path only", () => {
    expect(getChatIdOfPath("/chat/c1")).toBe("c1");
    expect(getChatIdOfPath("/chat")).toBeNull();
    expect(getChatIdOfPath("/projects/p1")).toBeNull();
  });
});
