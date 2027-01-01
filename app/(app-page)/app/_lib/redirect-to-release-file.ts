import { type AppAbi, findReleaseFile } from "@/lib/app-release/release-schema";
import { readAppPageFlag } from "@/server/flags";
import { buildPublicBlobUrl } from "@/server/integrations/blob/blob-config";
import { getBlobReadFront } from "@/server/integrations/blob/blob-read-front";

import { loadOfferedRelease } from "./load-offered-release";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * 302 to the release's file in our store; through our proxy's front for a
 * visitor who came by the proxy. The address is made of the release alone,
 * never of the request. `download=1` makes the store answer with
 * `Content-Disposition: attachment`.
 */
export const redirectToReleaseFile = async (
  request: Request,
  abi: AppAbi
): Promise<Response> => {
  const release = await loadOfferedRelease(readAppPageFlag);
  const file =
    release && !release.isDownloadPaused
      ? findReleaseFile(release, abi)
      : undefined;
  if (!file) {
    return new Response("Not Found", { status: 404, headers: NO_STORE });
  }

  try {
    const readFront = getBlobReadFront(request.headers);
    const fileUrl = readFront
      ? `${readFront.frontUrl}/${file.path}`
      : buildPublicBlobUrl(file.path);

    return new Response(null, {
      status: 302,
      headers: { ...NO_STORE, Location: `${fileUrl}?download=1` },
    });
  } catch (error) {
    console.error(
      `[app-release] Could not make the address of the ${abi} file`,
      error
    );

    return new Response("Service Unavailable", {
      status: 503,
      headers: NO_STORE,
    });
  }
};
