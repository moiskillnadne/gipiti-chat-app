import { getGatewayCatalog } from "@/server/integrations/ai-gateway/catalog";
import type { GatewayCatalog } from "@/server/integrations/ai-gateway/parse-catalog";
import {
  authenticatePublicRequest,
  type PublicApiRequestDeps,
  type PublicRequestRefusal,
} from "@/server/modules/public-api/authenticate-request";
import {
  buildPublicApiErrorResponse,
  type PublicApiErrorCode,
} from "@/server/modules/public-api/errors";
import { STRIPPED_FIELDS } from "@/server/modules/public-api/prepare-upstream-body";
import { listPublicModels } from "@/server/modules/public-api/resolve-model";

export type { PublicApiRequestDeps } from "@/server/modules/public-api/authenticate-request";

/** What `created` says for every model: the API has no per-model date. */
const MODEL_CREATED_UNIX_SECONDS = 1_767_225_600;

const FALLBACK_OWNER = "gipiti";

/**
 * Parameters the catalog lists that the API does not honour, so the list never
 * advertises them: `web_search_options` and `background` are refused by
 * `validate-request-body.ts`; `models`, `provider`, `providerOptions` and
 * `service_tier` are removed by `prepare-upstream-body.ts`.
 */
export const UNADVERTISED_PARAMETERS: readonly string[] = [
  "web_search_options",
  "background",
  ...STRIPPED_FIELDS,
];

const advertisedParameters = (parameters: string[]): string[] =>
  parameters.filter((name) => !UNADVERTISED_PARAMETERS.includes(name));

const LISTED_DESPITE_REFUSAL_CODES: readonly PublicApiErrorCode[] = [
  "api_key_revoked",
  "api_key_expired",
  "api_disabled",
  "email_not_verified",
];

const isListedDespiteRefusal = (refusal: PublicRequestRefusal): boolean =>
  refusal.shouldAnswerAsText &&
  LISTED_DESPITE_REFUSAL_CODES.includes(refusal.code);

const modelListResponse = (catalog: GatewayCatalog): Response =>
  new Response(
    JSON.stringify({
      object: "list",
      data: listPublicModels(catalog).map((model) => ({
        id: model.id,
        object: "model",
        created: MODEL_CREATED_UNIX_SECONDS,
        owned_by: model.provider ?? FALLBACK_OWNER,
        // Known limits only: an unknown one is left out, never null.
        ...(model.contextWindowTokens === null
          ? {}
          : {
              context_length: model.contextWindowTokens,
              context_window: model.contextWindowTokens,
            }),
        ...(model.maxOutputTokens === null
          ? {}
          : { max_output_tokens: model.maxOutputTokens }),
        // The gateway's own shape, so a client can offer a reasoning picker.
        ...(advertisedParameters(model.supportedParameters).length === 0
          ? {}
          : {
              supported_parameters: advertisedParameters(
                model.supportedParameters
              ),
            }),
        ...(model.reasoningOptions.length === 0
          ? {}
          : { reasoning_options: model.reasoningOptions }),
      })),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );

/**
 * `GET /v1/models` of the public API: a plain `Request` in, a `Response` out.
 * The order is the cheap checks first: the key's shape, the address's budget
 * of key lookups (only for a well-formed key, right before the lookup by
 * hash), the key itself, the per-key and per-account limits (no payment
 * threshold: the list costs nothing), then the catalog. Every failure is in OpenAI's error format. The key and the
 * `Authorization` header never reach a log or a message.
 */
export const handleModelsRequest = async (
  request: Request,
  deps: PublicApiRequestDeps
): Promise<Response> => {
  const now = deps.now ?? (() => new Date());
  const getCatalog = deps.getCatalog ?? getGatewayCatalog;
  let apiKeyId: string | null = null;

  try {
    const authentication = await authenticatePublicRequest(
      request,
      { ...deps, shouldCheckPayments: false },
      now(),
      (knownKey) => {
        apiKeyId = knownKey.apiKeyId;
      }
    );
    // A key with "errors as answer" on must reach the chat call, where the
    // reason is shown as text: the list stays open to it for the refusals
    // of that kind. An unknown key and the limits keep their errors.
    if (
      authentication.kind === "refused" &&
      !isListedDespiteRefusal(authentication.refusal)
    ) {
      return authentication.response;
    }

    const catalog = await getCatalog();
    if (!catalog) {
      return buildPublicApiErrorResponse("service_unavailable");
    }

    return modelListResponse(catalog);
  } catch (error) {
    console.error("[public-api] GET /models failed", {
      apiKeyId,
      error:
        error instanceof Error
          ? `${error.name}: ${error.message}`
          : "unknown error",
    });

    return buildPublicApiErrorResponse("internal_error");
  }
};
