import {
  OUTPUT_CAP_FIELDS,
  type RequestShape,
} from "@/server/modules/public-api/estimate-cost";

/**
 * Top-level fields of the gateway's own routing and fallback options: the
 * client must not pick providers or fallback models on our account.
 * (`models`: model fallbacks; `provider`: the `sort` shorthand.) Source: the
 * gateway's OpenAI Chat Completions configuration page,
 * https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/advanced
 */
const STRIPPED_TOP_LEVEL_FIELDS = ["models", "provider"] as const;

/**
 * Everything the gateway reads from `providerOptions.gateway` (`order`,
 * `only`, `sort`, `models`, `byok`, `providerTimeouts`, `caching`, reporting
 * `user` and `tags`) changes routing, credentials or billing on our gateway
 * account, so the whole `gateway` key goes. Options of the model's own
 * provider (`providerOptions.openai`, ...) pass through.
 */
const GATEWAY_PROVIDER_OPTIONS_KEY = "gateway";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The request's `background: true` is refused: its cost is not in the answer. */
export const isBackgroundRequest = (body: Record<string, unknown>): boolean =>
  body.background === true;

/**
 * The JSON to forward: the gateway's model id, the output cap lowered to what
 * the reserved budget pays for (set in the client's own field, `max_tokens` /
 * `max_output_tokens` when it gave none), and without the gateway's own
 * routing options. Everything else is untouched.
 */
export const prepareUpstreamBody = ({
  body,
  gatewayModelId,
  shape,
  outputCap,
}: {
  body: Record<string, unknown>;
  gatewayModelId: string;
  shape: RequestShape;
  outputCap: number;
}): string => {
  const upstream: Record<string, unknown> = Object.fromEntries(
    Object.entries(body).filter(
      ([field]) =>
        !(STRIPPED_TOP_LEVEL_FIELDS as readonly string[]).includes(field)
    )
  );
  upstream.model = gatewayModelId;
  if (isRecord(upstream.providerOptions)) {
    const kept = Object.fromEntries(
      Object.entries(upstream.providerOptions).filter(
        ([provider]) => provider !== GATEWAY_PROVIDER_OPTIONS_KEY
      )
    );
    upstream.providerOptions = kept;
  }
  if (
    isRecord(upstream.providerOptions) &&
    Object.keys(upstream.providerOptions).length === 0
  ) {
    upstream.providerOptions = undefined;
  }

  // Every cap field the client set is lowered, not just one: the gateway may
  // read either, and the lower one must win.
  const capFields = OUTPUT_CAP_FIELDS[shape];
  const givenFields = capFields.filter(
    (field) => upstream[field] !== undefined && upstream[field] !== null
  );
  const fieldsToSet =
    givenFields.length > 0 ? givenFields : [defaultCapField(shape)];
  for (const field of fieldsToSet) {
    upstream[field] = outputCap;
  }

  return JSON.stringify(upstream);
};

const defaultCapField = (shape: RequestShape): string =>
  shape === "chat" ? "max_tokens" : "max_output_tokens";
