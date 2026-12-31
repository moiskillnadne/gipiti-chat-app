import {
  highestAmount,
  parseUsdAmount,
  sumPresentAmounts,
} from "./parse-usd-amount";

/**
 * What a generation cost, USD, from its provider metadata; null when the
 * gateway did not say. A generation served with our own provider key (BYOK)
 * reports `cost` 0 and the real amount in `marketCost`, so the highest amount
 * present counts.
 */
export const readCostUsd = (providerMetadata: unknown): number | null => {
  const gateway = (
    providerMetadata as { gateway?: Record<string, unknown> } | undefined
  )?.gateway;
  return gateway
    ? highestAmount([
        parseUsdAmount(gateway.gatewayCost),
        parseUsdAmount(gateway.cost),
        sumPresentAmounts([gateway.marketCost, gateway.surchargeCost]),
      ])
    : null;
};
