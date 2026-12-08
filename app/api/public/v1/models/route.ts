import { buildPublicApiDeps } from "@/app/api/public/_lib/public-api-deps";
import { handleModelsRequest } from "@/server/modules/public-api/handle-models";

// Reads the Authorization header and answers per account: never prerendered
// or cached. Only GET exists; Next answers other methods with 405.
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> =>
  handleModelsRequest(request, buildPublicApiDeps(request));
