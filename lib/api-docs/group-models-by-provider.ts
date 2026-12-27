import type { ApiModelDto } from "@/client/shared/api/types";

export type ModelGroup = {
  /** The provider id, or `null` for models with no known provider. */
  provider: string | null;
  models: ApiModelDto[];
};

/**
 * Groups models by provider. Groups follow `providerOrder` (the order the
 * catalog uses elsewhere); a provider it does not list comes after them by
 * id, and models with no provider come last. Inside a group models are sorted
 * by name.
 */
export const groupModelsByProvider = (
  models: readonly ApiModelDto[],
  providerOrder: readonly string[]
): ModelGroup[] => {
  const byProvider = new Map<string | null, ApiModelDto[]>();
  for (const model of models) {
    const provider = model.provider ?? null;
    byProvider.set(provider, [...(byProvider.get(provider) ?? []), model]);
  }

  const rank = (provider: string | null): number => {
    if (provider === null) {
      return Number.MAX_SAFE_INTEGER;
    }
    const index = providerOrder.indexOf(provider);

    return index === -1 ? providerOrder.length : index;
  };

  return [...byProvider.entries()]
    .sort(
      ([first], [second]) =>
        rank(first) - rank(second) ||
        String(first).localeCompare(String(second))
    )
    .map(([provider, items]) => ({
      provider,
      models: [...items].sort((first, second) =>
        first.name.localeCompare(second.name)
      ),
    }));
};
