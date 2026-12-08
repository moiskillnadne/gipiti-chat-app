import { z } from "zod/v4";

import { openEnum } from "@/server/api/_kit/open-enum";
import { KNOWN_MODEL_PROVIDERS } from "@/server/api/v1/_schemas/model";
import { moneySchema } from "@/server/api/v1/_schemas/money";

export const apiModelSchema = z.object({
  id: z
    .string()
    .meta({ description: "The id an API client sends as `model`." }),
  name: z.string(),
  provider: openEnum(KNOWN_MODEL_PROVIDERS).nullable(),
  inputPricePerMillion: moneySchema.nullable().meta({
    description:
      "Per 1 000 000 input tokens, base price, in the account's currency, markup included. Null when the account has no balance or no exchange rate is known. Long contexts cost more.",
  }),
  outputPricePerMillion: moneySchema
    .nullable()
    .meta({ description: "Per 1 000 000 output tokens; as above." }),
});

export const apiModelListSchema = z.object({
  items: z.array(apiModelSchema),
  markup: z
    .number()
    .meta({ description: "The factor applied to the provider's price." }),
});

export type ApiModel = z.infer<typeof apiModelSchema>;
export type ApiModelList = z.infer<typeof apiModelListSchema>;
