/**
 * What each of the given keys has spent since the start of the current
 * calendar month, in minor units of the owner's balance currency.
 *
 * Returns zero for every key until `Transaction.api_key_id` exists (the
 * billing PR adds it); nothing is charged through a key before that, so zero
 * is the true figure. This is the one place that changes then.
 */
export const getApiKeySpendThisMonth = (
  keyIds: readonly string[]
): Promise<Map<string, number>> =>
  Promise.resolve(new Map(keyIds.map((keyId) => [keyId, 0])));
