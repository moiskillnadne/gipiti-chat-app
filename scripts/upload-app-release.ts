/**
 * Uploads a build of the Android app to our Blob store and prints what goes into
 * `lib/app-release/published-release.ts`. The steps are in
 * `lib/app-release/CLAUDE.md`.
 *
 *   BLOB_READ_WRITE_TOKEN=... pnpm exec tsx scripts/upload-app-release.ts <folder with release.json>
 */
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import { BlobNotFoundError, head, put } from "@vercel/blob";
import { z } from "zod/v4";

import {
  APP_RELEASE_STORE_PREFIX,
  type AppRelease,
  appReleaseSchema,
  appVersionSchema,
  builtFileSchema,
} from "@/lib/app-release/release-schema";
import { buildPublicBlobUrl } from "@/server/integrations/blob/blob-config";

const APK_CONTENT_TYPE = "application/vnd.android.package-archive";
const MANIFEST_NAME = "release.json";

const manifestSchema = z.object({
  version: appVersionSchema,
  code: z.number().int().positive(),
  // A build made to be checked has another channel and is never given out.
  channel: z.literal("site"),
  files: z.array(builtFileSchema).min(1),
});

export class ReleaseUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReleaseUploadError";
  }
}

const hashFile = async (path: string): Promise<string> => {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk as Buffer);
  }

  return hash.digest("hex");
};

/** `release.json` as the release the site reads, with today's date in Moscow. */
const readRelease = async (folder: string, now: Date): Promise<AppRelease> => {
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(join(folder, MANIFEST_NAME), "utf8"))
  );

  return appReleaseSchema.parse({
    version: manifest.version,
    code: manifest.code,
    channel: manifest.channel,
    date: new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Europe/Moscow",
    }).format(now),
    notes: [],
    files: manifest.files.map((file) => ({
      ...file,
      path: `${APP_RELEASE_STORE_PREFIX}${manifest.version}-${manifest.code}/${file.name}`,
    })),
  });
};

/** A file that is not what the build says is never uploaded. */
const checkFile = async (
  folder: string,
  { name, bytes, sha256 }: AppRelease["files"][number]
): Promise<void> => {
  const path = join(folder, basename(name));
  const { size } = await stat(path);
  if (size !== bytes) {
    throw new ReleaseUploadError(
      `${name}: ${size} bytes, ${MANIFEST_NAME} says ${bytes}`
    );
  }
  const hash = await hashFile(path);
  if (hash !== sha256) {
    throw new ReleaseUploadError(
      `${name}: its sha256 is ${hash}, not that of ${MANIFEST_NAME}`
    );
  }
};

/** This version of the SDK overwrites without a word, so the store is asked first. */
const assertNotUploaded = async (pathname: string): Promise<void> => {
  try {
    await head(buildPublicBlobUrl(pathname));
  } catch (error) {
    if (error instanceof BlobNotFoundError) {
      return;
    }
    throw error;
  }
  throw new ReleaseUploadError(
    `${pathname} is already in the store. Raise the version code`
  );
};

/** Checks every file, then that none is in the store, then uploads them. */
export const uploadAppRelease = async (
  folder: string,
  now: Date = new Date()
): Promise<AppRelease> => {
  const release = await readRelease(folder, now);
  for (const file of release.files) {
    await checkFile(folder, file);
  }
  for (const file of release.files) {
    await assertNotUploaded(file.path);
  }
  for (const file of release.files) {
    await put(file.path, createReadStream(join(folder, basename(file.name))), {
      access: "public",
      addRandomSuffix: false,
      contentType: APK_CONTENT_TYPE,
      multipart: true,
    });
  }

  return release;
};

const main = async (): Promise<void> => {
  const folder = process.argv[2];
  if (!folder) {
    throw new ReleaseUploadError("Give the folder that holds release.json");
  }
  const release = await uploadAppRelease(folder);
  console.log("Uploaded. Put this into lib/app-release/published-release.ts:");
  console.log(
    `export const PUBLISHED_RELEASE: AppRelease | null = ${JSON.stringify(release, null, 2)};`
  );
};

// Not when a test imports it.
if (process.argv[1]?.endsWith("upload-app-release.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
