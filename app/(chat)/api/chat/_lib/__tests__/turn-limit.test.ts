import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHAT_TURN_MAX_DURATION_SECONDS } from "../turn-limit";

const MAX_DURATION_LITERAL = /export const maxDuration = (\d+);/;

const APP_DIR = join(__dirname, "../../../../..");

const TURN_ROUTES = [
  "(chat)/api/chat/route.ts",
  "api/v1/chats/[chatId]/turns/route.ts",
  "api/v1/chats/[chatId]/stream/route.ts",
];

// A route module pulls in the whole server, so its literal is read as text.
const readRouteMaxDuration = (route: string): number => {
  const routeSource = readFileSync(join(APP_DIR, route), "utf8");
  const match = MAX_DURATION_LITERAL.exec(routeSource);
  return Number(match?.[1]);
};

describe("chat turn limit", () => {
  it.each(TURN_ROUTES)("equals the maxDuration of %s", (route) => {
    expect(readRouteMaxDuration(route)).toBe(CHAT_TURN_MAX_DURATION_SECONDS);
  });
});
