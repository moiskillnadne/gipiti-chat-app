import { describe, expect, it } from "vitest";

import { GET } from "@/app/.well-known/assetlinks.json/route";
import {
  ANDROID_CERTIFICATE_FINGERPRINTS,
  buildAssetLinks,
} from "@/lib/app-links/android-app";

const FINGERPRINT_PATTERN = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/;

const FINGERPRINT = Array.from({ length: 32 }, () => "A1").join(":");

describe("ANDROID_CERTIFICATE_FINGERPRINTS", () => {
  it("holds only upper-case SHA-256 pairs joined by colons", () => {
    const malformed = ANDROID_CERTIFICATE_FINGERPRINTS.filter(
      (fingerprint) => !FINGERPRINT_PATTERN.test(fingerprint)
    );

    expect(malformed).toEqual([]);
  });

  it("lists each certificate once", () => {
    expect(new Set(ANDROID_CERTIFICATE_FINGERPRINTS).size).toBe(
      ANDROID_CERTIFICATE_FINGERPRINTS.length
    );
  });
});

describe("buildAssetLinks", () => {
  it("states nothing without a certificate", () => {
    expect(buildAssetLinks([])).toEqual([]);
  });

  it("names the app and its certificates", () => {
    expect(buildAssetLinks([FINGERPRINT])).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "ru.gipiti.app",
          sha256_cert_fingerprints: [FINGERPRINT],
        },
      },
    ]);
  });
});

describe("GET /.well-known/assetlinks.json", () => {
  it("answers JSON with no redirect and no cookie", async () => {
    const response = GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.getSetCookie()).toEqual([]);
    expect(await response.json()).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "ru.gipiti.app",
          sha256_cert_fingerprints: ANDROID_CERTIFICATE_FINGERPRINTS,
        },
      },
    ]);
  });
});
