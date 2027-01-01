/**
 * The Android app and the https links it opens. Android opens a link of ours
 * straight in the app once `/.well-known/assetlinks.json` names the
 * certificate the installed app is signed with.
 */
export const ANDROID_PACKAGE_NAME = "ru.gipiti.app";

/** Where a sign-in started in the Android app may return. */
export const ANDROID_SIGN_IN_URL = "https://gipiti.ru/app/sign-in";

/**
 * SHA-256 fingerprints of the signing certificates, one for each key the app is
 * signed with. A fingerprint is public. To add one, take the `SHA256:` line of
 * `keytool -list -v -keystore <file> -alias <alias>` (or of the store's console
 * when the store signs) and paste it as it is: 32 upper-case hex pairs joined
 * by colons, `14:6D:…:C5`. With an empty list no phone verifies the link.
 */
export const ANDROID_CERTIFICATE_FINGERPRINTS: readonly string[] = [];

type AssetLinkStatement = {
  relation: string[];
  target: {
    namespace: "android_app";
    package_name: string;
    sha256_cert_fingerprints: readonly string[];
  };
};

/** The Digital Asset Links statements; none while there is no certificate. */
export const buildAssetLinks = (
  fingerprints: readonly string[]
): AssetLinkStatement[] =>
  fingerprints.length === 0
    ? []
    : [
        {
          relation: ["delegate_permission/common.handle_all_urls"],
          target: {
            namespace: "android_app",
            package_name: ANDROID_PACKAGE_NAME,
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ];
