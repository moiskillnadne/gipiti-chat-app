import { redirectToReleaseFile } from "../_lib/redirect-to-release-file";

/** The main file, for 64-bit phones. Next answers `HEAD` with it too. */
export const GET = (request: Request): Promise<Response> =>
  redirectToReleaseFile(request, "arm64-v8a");
