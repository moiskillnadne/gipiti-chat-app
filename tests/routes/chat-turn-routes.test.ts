import { expect, test } from "@playwright/test";

/**
 * The streaming chat routes of v1 are route files of their own beside the
 * catch-all. They must answer their own paths and leave every other chat path
 * to the catch-all. Nobody is signed in: a 401 shows that a procedure (or a
 * raw route) received the request, and an unmatched path would answer 404.
 */

// Fixed ids: a test title must not differ between the workers.
const CHAT = "/api/v1/chats/3f0b2c1e-6f0a-4d53-9f0e-1c2d3e4f5a6b";
const MESSAGE = "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";

const catchAllRequests = [
  ["GET", CHAT],
  ["PATCH", CHAT],
  ["DELETE", CHAT],
  ["GET", `${CHAT}/votes`],
  ["PUT", `${CHAT}/messages/${MESSAGE}/vote`],
  ["DELETE", `${CHAT}/messages?fromMessageId=${MESSAGE}`],
] as const;

const rawRoutes = [
  ["POST", `${CHAT}/turns`],
  ["GET", `${CHAT}/stream`],
  ["POST", `${CHAT}/turns/${MESSAGE}/stop`],
] as const;

const body = { projectId: null, isUpvoted: true };

test.describe("v1 chat paths", () => {
  for (const [method, path] of catchAllRequests) {
    test(`${method} ${path.replace(CHAT, "chat")} reaches the catch-all`, async ({
      request,
    }) => {
      const response = await request.fetch(path, {
        method,
        headers: { authorization: "Bearer nobody" },
        ...(method === "GET" || method === "DELETE" ? {} : { data: body }),
      });

      expect(response.status()).toBe(401);
      expect(response.headers()["x-request-id"]).toBeTruthy();
    });
  }

  for (const [method, path] of rawRoutes) {
    test(`${method} ${path.replace(CHAT, "chat")} has a route of its own`, async ({
      request,
    }) => {
      const signedOut = await request.fetch(path, { method });
      const wrongMethod = await request.fetch(path, { method: "PUT" });

      expect(signedOut.status()).toBe(401);
      expect((await signedOut.json()).data.reason).toBe("not_authenticated");
      expect(wrongMethod.status()).toBe(405);
      expect((await wrongMethod.json()).data.reason).toBe("method_not_allowed");
      expect(signedOut.headers()["x-request-id"]).toBeTruthy();
      expect(wrongMethod.headers()["x-request-id"]).toBeTruthy();
    });
  }
});
