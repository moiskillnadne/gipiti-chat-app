import {
  OUTPUT_CAP_FIELDS,
  REASONING_BUDGET_PATHS,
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
 * Fields stripped because they change what the request costs or reads beyond
 * its priced tokens. `providerOptions` goes whole, not only its `gateway` key:
 * the gateway's routing options sit there (`order`, `only`, `sort`, `models`,
 * `byok`, `caching`, ...), and so do the model providers' own switches for
 * priced extras (a thinking budget, hosted search, a priority tier), none of
 * which the estimate sees. `service_tier` selects a priced tier (priority or
 * flex) with a different rate.
 */
export const STRIPPED_FIELDS = [
  ...STRIPPED_TOP_LEVEL_FIELDS,
  "providerOptions",
  "service_tier",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The request's `background: true` is refused: its cost is not in the answer. */
export const isBackgroundRequest = (body: Record<string, unknown>): boolean =>
  body.background === true;

/**
 * The JSON to forward: the gateway's model id, every output cap field lowered
 * to what the reserved budget pays for (`max_tokens` / `max_output_tokens`
 * set when the client gave none of its shape's), reasoning budgets lowered to
 * that cap, `store: false` on Responses, and without the gateway's routing
 * options, `providerOptions` and `service_tier`. Everything else is untouched.
 */
export const prepareUpstreamBody = ({
  body,
  gatewayModelId,
  shape,
  outputCap,
  searchCalls = 0,
}: {
  body: Record<string, unknown>;
  gatewayModelId: string;
  shape: RequestShape;
  outputCap: number;
  /** The searches to allow (`affordableSearchCalls`); 0 sets no limit. */
  searchCalls?: number;
}): string => {
  const upstream: Record<string, unknown> = Object.fromEntries(
    Object.entries(body).filter(
      ([field]) => !(STRIPPED_FIELDS as readonly string[]).includes(field)
    )
  );
  upstream.model = gatewayModelId;
  if (shape === "responses") {
    // A stored response is a read of state the estimate does not price.
    upstream.store = false;
    if (Array.isArray(upstream.input)) {
      // The gateway refuses a replayed search call without its tool output.
      upstream.input = upstream.input.filter(
        (item) => !(isRecord(item) && item.type === "web_search_call")
      );
    }
  }
  if (searchCalls > 0) {
    upstream.max_tool_calls = searchCalls;
  }

  // Every cap field the client set is lowered, whatever the route: the
  // gateway may read any of them, and the lowest must win. The shape's own
  // field is set when the client gave none of the shape's.
  const givenFields = OUTPUT_CAP_FIELDS.filter(
    (field) => upstream[field] !== undefined && upstream[field] !== null
  );
  const shapeFields = SHAPE_CAP_FIELDS[shape];
  const hasShapeField = givenFields.some((field) =>
    shapeFields.includes(field)
  );
  const fieldsToSet = hasShapeField
    ? givenFields
    : [...givenFields, defaultCapField(shape)];
  for (const field of fieldsToSet) {
    upstream[field] = outputCap;
  }

  // A reasoning budget never exceeds the output cap it is priced under.
  for (const [container, field] of REASONING_BUDGET_PATHS) {
    const holder = upstream[container];
    if (isRecord(holder) && typeof holder[field] === "number") {
      upstream[container] = {
        ...holder,
        [field]: Math.min(holder[field], outputCap),
      };
    }
  }

  return JSON.stringify(upstream);
};

const SHAPE_CAP_FIELDS: Record<RequestShape, readonly string[]> = {
  chat: ["max_completion_tokens", "max_tokens"],
  responses: ["max_output_tokens"],
};

const defaultCapField = (shape: RequestShape): string =>
  shape === "chat" ? "max_tokens" : "max_output_tokens";
