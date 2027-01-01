import { describe, expect, it } from "vitest";

import { buildAppPageJsonLd } from "@/app/(app-page)/app/_lib/app-page-seo";
import { SAMPLE_RELEASE } from "@/lib/app-release/sample-release";

describe("the JSON-LD of /app", () => {
  it("names the download", () => {
    expect(buildAppPageJsonLd(SAMPLE_RELEASE)).toHaveProperty(
      "downloadUrl",
      "https://gipiti.ru/app/android"
    );
  });

  it("names none while the download is paused", () => {
    const jsonLd = buildAppPageJsonLd({
      ...SAMPLE_RELEASE,
      isDownloadPaused: true,
    });

    expect(jsonLd).not.toHaveProperty("downloadUrl");
  });
});
