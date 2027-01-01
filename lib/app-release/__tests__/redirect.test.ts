import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getMainFile } from "@/app/(app-page)/app/android/route";
import { GET as getOldFile } from "@/app/(app-page)/app/android-32/route";
import { getAppRelease } from "@/lib/app-release/get-app-release";
import { SAMPLE_RELEASE } from "@/lib/app-release/sample-release";
import { readAppPageFlag } from "@/server/flags";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";

vi.mock("@/server/flags", () => ({ readAppPageFlag: vi.fn() }));
vi.mock("@/lib/app-release/get-app-release", () => ({
  getAppRelease: vi.fn(),
}));
vi.mock("@/server/integrations/blob/blob-read-front", () => ({
  getBlobReadFront: vi.fn(),
}));

const STORE = "https://abc123.public.blob.vercel-storage.com";
const PATH = "app-releases/android/1.0.0-1/gipiti-1.0.0";

// A query in the request must not reach the address.
const request = new Request(
  "https://gipiti.ru/app/android?url=https://evil.test"
);

beforeEach(() => {
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_ABC123_secret");
  vi.mocked(readAppPageFlag).mockResolvedValue(true);
  vi.mocked(getAppRelease).mockReturnValue(SAMPLE_RELEASE);
  vi.mocked(getBlobReadFront).mockReturnValue(null);
});

afterEach(() => vi.unstubAllEnvs());

describe("the downloads of the Android app", () => {
  it.each([
    ["64-bit", getMainFile, `${PATH}.apk`],
    ["32-bit", getOldFile, `${PATH}-armv7.apk`],
  ])(
    "sends the %s file to the store as an attachment",
    async (_name, get, path) => {
      const response = await get(request);

      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(
        `${STORE}/${path}?download=1`
      );
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  );

  it("goes through the read front for a visitor behind our proxy", async () => {
    vi.mocked(getBlobReadFront).mockReturnValue({
      storeHost: "abc123.public.blob.vercel-storage.com",
      frontUrl: "https://gipiti.ru/_blob-read",
    });

    const response = await getMainFile(request);

    expect(response.headers.get("location")).toBe(
      `https://gipiti.ru/_blob-read/${PATH}.apk?download=1`
    );
  });

  it.each([
    ["the flag off", () => vi.mocked(readAppPageFlag).mockResolvedValue(false)],
    ["no release", () => vi.mocked(getAppRelease).mockReturnValue(null)],
    [
      "a paused download",
      () =>
        vi
          .mocked(getAppRelease)
          .mockReturnValue({ ...SAMPLE_RELEASE, isDownloadPaused: true }),
    ],
    [
      "no file for the processor",
      () =>
        vi.mocked(getAppRelease).mockReturnValue({
          ...SAMPLE_RELEASE,
          files: [SAMPLE_RELEASE.files[0]],
        }),
    ],
  ])("is 404 with %s", async (_name, arrange) => {
    arrange();

    const response = await getOldFile(request);

    expect(response.status).toBe(404);
  });
});
