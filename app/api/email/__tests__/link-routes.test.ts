import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as linkPost } from "@/app/api/email/link/route";
import {
  GET as oneClickGet,
  POST as oneClickPost,
} from "@/app/api/email/unsubscribe/route";
import { GET as openGet } from "@/app/email/open/route";

const actions = vi.hoisted(() => ({
  readLinkPurpose: vi.fn(),
  readLink: vi.fn(),
  unsubscribeByLink: vi.fn(),
  resubscribeByLink: vi.fn(),
  subscribeByLink: vi.fn(),
}));
const isOneClickLimited = vi.hoisted(() => vi.fn());

vi.mock("@/server/modules/email-preferences/link-actions", () => actions);
vi.mock("@/app/api/email/_lib/one-click-limit", () => ({ isOneClickLimited }));

const ORIGIN = "https://gipiti.test";
const DONE = { kind: "done", maskedEmail: "a•••@example.ru" };

const pagePost = (
  fields: Record<string, string>,
  headers: Record<string, string> = {}
): NextRequest =>
  new NextRequest(`${ORIGIN}/api/email/link`, {
    method: "POST",
    headers: {
      accept: "application/json",
      cookie: "gipiti_email_link=token",
      "sec-fetch-site": "same-origin",
      ...headers,
    },
    body: new URLSearchParams(fields),
  });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockReturnValue();
  actions.unsubscribeByLink.mockResolvedValue(DONE);
  isOneClickLimited.mockResolvedValue(false);
});

describe("GET /email/open", () => {
  it.each([
    ["unsubscribe", "/email/unsubscribe"],
    ["subscribe", "/email/subscribe"],
  ])("moves a token to %s into a cookie", (purpose, location) => {
    actions.readLinkPurpose.mockReturnValue(purpose);

    const response = openGet(new NextRequest(`${ORIGIN}/email/open?token=abc`));

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(location);
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const cookie = response.cookies.get("gipiti_email_link");
    expect(cookie).toMatchObject({
      value: "abc",
      httpOnly: true,
      sameSite: "lax",
      maxAge: 3600,
    });
    expect(actions.unsubscribeByLink).not.toHaveBeenCalled();
  });

  it("clears the cookie for a bad token", () => {
    actions.readLinkPurpose.mockReturnValue(null);

    const response = openGet(new NextRequest(`${ORIGIN}/email/open?token=bad`));

    expect(response.headers.get("location")).toBe("/email/unsubscribe");
    expect(response.cookies.get("gipiti_email_link")?.value).toBe("");
  });
});

describe("POST /api/email/unsubscribe", () => {
  const post = (init: RequestInit = {}): NextRequest =>
    new NextRequest(`${ORIGIN}/api/email/unsubscribe?token=abc`, {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
      ...(init as object),
    });

  const multipart = (): FormData => {
    const form = new FormData();
    form.set("List-Unsubscribe", "One-Click");
    return form;
  };

  it.each([
    [
      "a form-encoded",
      new URLSearchParams({ "List-Unsubscribe": "One-Click" }),
    ],
    ["a multipart", multipart()],
  ])("unsubscribes on %s body from anywhere", async (_name, body) => {
    const response = await oneClickPost(
      new NextRequest(`${ORIGIN}/api/email/unsubscribe?token=abc`, {
        method: "POST",
        body,
      })
    );

    expect(response.status).toBe(200);
    expect(actions.unsubscribeByLink).toHaveBeenCalledWith("abc", "one_click");
  });

  it("answers 400 to a bad token", async () => {
    actions.unsubscribeByLink.mockResolvedValue({ kind: "bad_link" });

    expect((await oneClickPost(post())).status).toBe(400);
  });

  it("answers 500 when the write failed", async () => {
    actions.unsubscribeByLink.mockRejectedValue(new Error("database"));

    expect((await oneClickPost(post())).status).toBe(500);
  });

  it("answers 429 past the limit, writing nothing", async () => {
    isOneClickLimited.mockResolvedValue(true);

    expect((await oneClickPost(post())).status).toBe(429);
    expect(actions.unsubscribeByLink).not.toHaveBeenCalled();
  });

  it("sends a GET on to the page with the same token", () => {
    const response = oneClickGet(
      new NextRequest(`${ORIGIN}/api/email/unsubscribe?token=a%2Bb`)
    );

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/email/open?token=a%2Bb");
    expect(actions.unsubscribeByLink).not.toHaveBeenCalled();
  });
});

describe("POST /api/email/link", () => {
  it("acts with the token of the cookie and marks the link handled", async () => {
    const response = await linkPost(pagePost({ action: "unsubscribe" }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(DONE);
    expect(actions.unsubscribeByLink).toHaveBeenCalledWith(
      "token",
      "email_link"
    );
    expect(response.cookies.get("gipiti_email_link_handled")?.value).toBe("1");
  });

  it("passes the wording the page showed", async () => {
    actions.subscribeByLink.mockResolvedValue(DONE);

    await linkPost(
      pagePost({ action: "subscribe", textVersion: "subscribe-page-1" })
    );

    expect(actions.subscribeByLink).toHaveBeenCalledWith(
      "token",
      "subscribe-page-1"
    );
  });

  it.each([
    ["cross-site", { "sec-fetch-site": "cross-site" }],
    ["same-site", { "sec-fetch-site": "same-site" }],
  ])("refuses a %s request", async (_name, headers) => {
    const response = await linkPost(
      pagePost({ action: "unsubscribe" }, headers)
    );

    expect(response.status).toBe(403);
    expect(actions.unsubscribeByLink).not.toHaveBeenCalled();
  });

  it("passes on whether the unsubscribe can be taken back", async () => {
    actions.unsubscribeByLink.mockResolvedValue({
      ...DONE,
      canResubscribe: true,
    });

    const response = await linkPost(pagePost({ action: "unsubscribe" }));

    await expect(response.json()).resolves.toMatchObject({
      canResubscribe: true,
    });
  });

  it.each([
    [true, 200],
    [false, 500],
  ])(
    "answers a late «Вернуть советы» by the state (subscribed: %s)",
    async (isSubscribed, status) => {
      actions.resubscribeByLink.mockResolvedValue({
        kind: "refused",
        reason: "no_recent_unsubscribe",
      });
      actions.readLink.mockResolvedValue({
        maskedEmail: DONE.maskedEmail,
        isSubscribed,
        canResubscribe: false,
      });

      const response = await linkPost(pagePost({ action: "resubscribe" }));

      expect(response.status).toBe(status);
    }
  );

  it("refuses an unknown action", async () => {
    const response = await linkPost(pagePost({ action: "delete" }));

    expect(response.status).toBe(400);
  });

  it.each([
    [{ kind: "bad_link" }, 400],
    [{ kind: "refused", reason: "email_not_verified" }, 500],
  ])("answers %o", async (result, status) => {
    actions.resubscribeByLink.mockResolvedValue(result);

    const response = await linkPost(pagePost({ action: "resubscribe" }));

    expect(response.status).toBe(status);
    expect(response.cookies.get("gipiti_email_link_handled")).toBeUndefined();
  });

  it.each([
    [DONE, "/email/unsubscribe"],
    [null, "/email/unsubscribe?failed=1"],
  ])(
    "sends a form without a script back to its page (%o)",
    async (result, location) => {
      if (result) {
        actions.unsubscribeByLink.mockResolvedValue(result);
      } else {
        actions.unsubscribeByLink.mockRejectedValue(new Error("database"));
      }

      const response = await linkPost(
        pagePost({ action: "unsubscribe" }, { accept: "text/html" })
      );

      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(location);
    }
  );
});
