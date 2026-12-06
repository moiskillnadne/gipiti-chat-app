import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CHAT_TURN_MAX_DURATION_SECONDS } from "../turn-limit";

const MAX_DURATION_LITERAL = /export const maxDuration = (\d+);/;

// The route module pulls in the whole server, so its literal is read as text.
const readRouteMaxDuration = (): number => {
  const routeSource = readFileSync(join(__dirname, "../../route.ts"), "utf8");
  const match = MAX_DURATION_LITERAL.exec(routeSource);
  return Number(match?.[1]);
};

describe("chat turn limit", () => {
  it("equals the maxDuration of POST /api/chat", () => {
    expect(CHAT_TURN_MAX_DURATION_SECONDS).toBe(readRouteMaxDuration());
  });
});
