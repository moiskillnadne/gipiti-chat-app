import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { QR_ADDRESS, QR_PATH, QR_SIZE } from "@/components/app-page/qr-code";

describe("the QR code of /app", () => {
  it("is the code that was decoded to the page's address", () => {
    // The hash of the path that a QR reader turned back into `QR_ADDRESS`.
    const hash = createHash("sha256").update(QR_PATH).digest("hex");

    expect(QR_ADDRESS).toBe("https://gipiti.ru/app");
    expect(QR_SIZE).toBe(27);
    expect(hash).toBe(
      "87baf8db974a873b7ab6d16c9caa09a422d9c3dfa7165e9b85e1d9d1e37b8a40"
    );
  });
});
