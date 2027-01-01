import { redirectToReleaseFile } from "../_lib/redirect-to-release-file";

/** The file for old 32-bit phones. */
export const GET = (request: Request): Promise<Response> =>
  redirectToReleaseFile(request, "armeabi-v7a");
