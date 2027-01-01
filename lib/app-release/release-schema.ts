import { z } from "zod/v4";

/** The main file and the one for old phones, by the name of their processor. */
export const APP_ABIS = ["arm64-v8a", "armeabi-v7a"] as const;

export type AppAbi = (typeof APP_ABIS)[number];

export const APP_RELEASE_STORE_PREFIX = "app-releases/android/";

const VERSION_PATTERN = /^\d{1,9}(\.\d{1,9}){0,3}$/;
const FILE_NAME_PATTERN = /^[A-Za-z0-9._-]+\.apk$/;
const STORE_PATH_PATTERN =
  /^app-releases\/android\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.apk$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export const appVersionSchema = z.string().regex(VERSION_PATTERN);

/** A file as the build describes it in `release.json`. */
export const builtFileSchema = z.object({
  name: z.string().regex(FILE_NAME_PATTERN),
  abi: z.enum(APP_ABIS),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(SHA256_PATTERN),
  // Android 5.0 to 16, the versions `toAndroidVersion` knows.
  minSdk: z.number().int().min(21).max(36),
});

const releaseFileSchema = z.strictObject({
  ...builtFileSchema.shape,
  /** Where the file lies in our Blob store. */
  path: z.string().regex(STORE_PATH_PATTERN),
});

export const appReleaseSchema = z
  .strictObject({
    version: appVersionSchema,
    code: z.number().int().positive(),
    channel: z.string().min(1),
    date: z.iso.date(),
    /** «Что нового», for a person who came to update. */
    notes: z.array(z.string().min(1)),
    /** The page says the file cannot be had; nothing is downloaded. */
    isDownloadPaused: z.boolean().optional(),
    files: z.array(releaseFileSchema).min(1).max(APP_ABIS.length),
  })
  .refine(
    ({ files }) => files.filter(({ abi }) => abi === "arm64-v8a").length === 1,
    "one arm64-v8a file is required"
  )
  .refine(
    ({ files }) => new Set(files.map(({ abi }) => abi)).size === files.length,
    "one file per processor"
  )
  .refine(
    ({ version, files }) =>
      files.every(
        ({ name, path }) => name.includes(version) && path.endsWith(`/${name}`)
      ),
    "a file's name holds the version and ends its path"
  );

export type AppRelease = z.infer<typeof appReleaseSchema>;

export type AppReleaseFile = AppRelease["files"][number];

export const findReleaseFile = (
  release: AppRelease,
  abi: AppAbi
): AppReleaseFile | undefined => release.files.find((file) => file.abi === abi);
