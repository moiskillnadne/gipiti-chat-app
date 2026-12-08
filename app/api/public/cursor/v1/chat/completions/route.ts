import { buildPublicApiDeps } from "@/app/api/public/_lib/public-api-deps";
import { CURSOR_CHAT_COMPLETIONS_ROUTE } from "@/server/modules/public-api/generation-routes";
import { handleGenerationRequest } from "@/server/modules/public-api/handle-generation";
import { rejectMethod } from "@/server/modules/public-api/method-not-allowed";

// A generation can stream for minutes (the chat route's limit), is answered
// per account and is never cached. Other methods answer 405 in the API's
// format.
export const maxDuration = 800;
export const dynamic = "force-dynamic";

export const POST = (request: Request): Promise<Response> =>
  handleGenerationRequest(
    request,
    buildPublicApiDeps(request),
    CURSOR_CHAT_COMPLETIONS_ROUTE
  );

export const GET = rejectMethod("POST");
export const PUT = rejectMethod("POST");
export const PATCH = rejectMethod("POST");
export const DELETE = rejectMethod("POST");
