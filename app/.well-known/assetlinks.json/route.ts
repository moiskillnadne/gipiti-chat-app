import {
  ANDROID_CERTIFICATE_FINGERPRINTS,
  buildAssetLinks,
} from "@/lib/app-links/android-app";

/** Digital Asset Links of the Android app — `/.well-known/assetlinks.json`. */
export function GET(): Response {
  return new Response(
    JSON.stringify(buildAssetLinks(ANDROID_CERTIFICATE_FINGERPRINTS)),
    {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=300",
      },
    }
  );
}
