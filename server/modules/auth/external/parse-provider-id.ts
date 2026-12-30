import {
  EXTERNAL_PROVIDER_IDS,
  type ExternalProviderId,
} from "@/server/modules/auth/external/provider-id";

export const parseProviderId = (value: string): ExternalProviderId | null =>
  EXTERNAL_PROVIDER_IDS.find((provider) => provider === value) ?? null;
