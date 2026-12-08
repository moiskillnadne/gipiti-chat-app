import { buildPublicApiDeps } from "@/app/api/public/_lib/public-api-deps";
import { handleModelsRequest } from "@/server/modules/public-api/handle-models";
import { rejectMethod } from "@/server/modules/public-api/method-not-allowed";

// Reads the Authorization header and answers per account: never prerendered
// or cached. Other methods answer 405 in the API's format.
export const dynamic = "force-dynamic";

export const GET = (request: Request): Promise<Response> =>
  handleModelsRequest(request, buildPublicApiDeps(request));

export const POST = rejectMethod("GET");
export const PUT = rejectMethod("GET");
export const PATCH = rejectMethod("GET");
export const DELETE = rejectMethod("GET");
