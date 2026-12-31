import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  INDEXNOW_KEY,
  IndexNowRejectedError,
  submitToIndexNow,
} from "@/server/integrations/indexnow/client";

const stubAnswer = (status: number) =>
  vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response(null, { status }));

describe("submitToIndexNow", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("posts the host, the key and the addresses to Yandex", async () => {
    const fetchSpy = stubAnswer(200);

    await submitToIndexNow(["https://gipiti.ru/models"]);

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe("https://yandex.com/indexnow");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      host: "gipiti.ru",
      key: INDEXNOW_KEY,
      urlList: ["https://gipiti.ru/models"],
    });
  });

  it("accepts 202, the answer while the key is being checked", async () => {
    stubAnswer(202);

    await expect(submitToIndexNow(["a"])).resolves.toBeUndefined();
  });

  it.each([400, 403, 422, 429, 500])("throws on %i", async (status) => {
    stubAnswer(status);

    await expect(submitToIndexNow(["a"])).rejects.toThrow(
      IndexNowRejectedError
    );
  });

  it("has its key file in public/", () => {
    const file = join(process.cwd(), "public", `${INDEXNOW_KEY}.txt`);

    expect(readFileSync(file, "utf8").trim()).toBe(INDEXNOW_KEY);
  });
});
