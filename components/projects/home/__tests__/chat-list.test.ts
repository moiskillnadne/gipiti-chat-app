import { describe, expect, it } from "vitest";
import type { ChatDto } from "@/client/shared/api/types";
import {
  appendPage,
  filterAddableChats,
  filterProjectChats,
  mergeFirstPage,
} from "@/components/projects/home/model/chat-list";

const buildChat = (
  id: string,
  day: number,
  projectId: string | null = "p1"
): ChatDto => ({
  id,
  title: id,
  projectId,
  createdAt: "2026-12-01T00:00:00.000Z",
  lastMessageAt: `2026-12-${String(day).padStart(2, "0")}T00:00:00.000Z`,
});

const idsOf = (chats: ChatDto[]): string[] => chats.map((chat) => chat.id);

describe("mergeFirstPage", () => {
  it("shows a chat that moved up once and keeps the older ones", () => {
    const known = [buildChat("b", 9), buildChat("a", 8), buildChat("c", 2)];
    const page = {
      items: [buildChat("a", 10), buildChat("b", 9)],
      nextCursor: "next",
    };

    expect(idsOf(mergeFirstPage(page, known))).toEqual(["a", "b", "c"]);
  });

  it("drops a chat that left the span of the first page", () => {
    const known = [buildChat("a", 9), buildChat("gone", 8), buildChat("b", 7)];
    const page = {
      items: [buildChat("a", 9), buildChat("b", 7)],
      nextCursor: "next",
    };

    expect(idsOf(mergeFirstPage(page, known))).toEqual(["a", "b"]);
  });

  it("trusts a page that holds the whole list", () => {
    const page = { items: [buildChat("a", 9)], nextCursor: null };

    expect(idsOf(mergeFirstPage(page, [buildChat("old", 1)]))).toEqual(["a"]);
  });
});

describe("appendPage", () => {
  it("adds only the chats not shown yet", () => {
    const next = appendPage(
      [buildChat("a", 9)],
      [buildChat("a", 9), buildChat("b", 8)]
    );

    expect(idsOf(next)).toEqual(["a", "b"]);
  });
});

describe("chat filters", () => {
  const chats = [buildChat("a", 9), buildChat("b", 8), buildChat("c", 7)];

  it("leaves out chats moved away and hidden ones", () => {
    const shown = filterProjectChats(
      chats,
      "p1",
      new Map([["a", { from: ["p1"], to: null }]]),
      new Set(["b"])
    );

    expect(idsOf(shown)).toEqual(["c"]);
  });

  it("offers only the chats that are not in the project", () => {
    const offered = filterAddableChats(
      [buildChat("in", 9), buildChat("out", 8, null), buildChat("x", 7, "p2")],
      "p1",
      new Map([["in", { from: ["p1"], to: null }]])
    );

    expect(idsOf(offered)).toEqual(["in", "out", "x"]);
  });
});
