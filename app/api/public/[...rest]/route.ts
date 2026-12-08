import { buildPublicApiErrorResponse } from "@/server/modules/public-api/errors";

// Any path under /api/public/ that has no route of its own: the OpenAI-format
// 404 an API client can parse, not the site's HTML page. Specific routes win
// over this catch-all.
export const dynamic = "force-dynamic";

const answerNotFound = (): Response => buildPublicApiErrorResponse("not_found");

export const GET = answerNotFound;
export const POST = answerNotFound;
export const PUT = answerNotFound;
export const PATCH = answerNotFound;
export const DELETE = answerNotFound;
export const HEAD = answerNotFound;
export const OPTIONS = answerNotFound;
