import { DEFAULT_CURRENCY_CODE } from "@/lib/billing/constants";
import { toMoney } from "@/server/api/v1/_mappers/billing";
import type {
  ApiKeyDto,
  ApiKeyListDto,
} from "@/server/api/v1/_schemas/api-key";
import type { ApiKey } from "@/server/db/schema";
import { deriveApiKeyStatus } from "@/server/modules/api-keys/api-key-status";
import { formatDisplayKey } from "@/server/modules/api-keys/display-key";
import type {
  ApiKeyAccess,
  ApiKeyAccessState,
} from "@/server/modules/api-keys/get-api-key-access";

/**
 * One key on the wire. Leaves out the owner and the hash. `currencyCode` is
 * the owner's balance currency; null when the owner has no balance row, in
 * which case nothing has been spent.
 */
export const toApiKeyDto = ({
  row,
  currencyCode,
  spentMinor,
  now,
}: {
  row: ApiKey;
  currencyCode: string | null;
  spentMinor: number;
  now: Date;
}): ApiKeyDto => ({
  id: row.id,
  name: row.name,
  displayKey: formatDisplayKey(row),
  status: deriveApiKeyStatus(row, now),
  spendLimit:
    row.spendLimitMinor === null
      ? null
      : toMoney(row.spendLimitMinor, currencyCode ?? DEFAULT_CURRENCY_CODE),
  spentThisMonth:
    currencyCode === null ? null : toMoney(spentMinor, currencyCode),
  expiresAt: row.expiresAt?.toISOString() ?? null,
  createdAt: row.createdAt.toISOString(),
  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  revokedAt: row.revokedAt?.toISOString() ?? null,
  answerErrorsAsText: row.shouldAnswerErrorsAsText,
});

export const toApiKeyListDto = ({
  state,
  payments,
  currencyCode,
  keys,
  spentByKeyId,
  maxKeys,
  baseUrl,
  now,
}: {
  state: ApiKeyAccessState;
  payments: ApiKeyAccess["payments"];
  currencyCode: string | null;
  keys: readonly ApiKey[];
  spentByKeyId: ReadonlyMap<string, number>;
  maxKeys: number;
  baseUrl: string;
  now: Date;
}): ApiKeyListDto => {
  const items = keys.map((row) =>
    toApiKeyDto({
      row,
      currencyCode,
      spentMinor: spentByKeyId.get(row.id) ?? 0,
      now,
    })
  );
  const totalSpentMinor = [...spentByKeyId.values()].reduce(
    (total, amount) => total + amount,
    0
  );

  return {
    items,
    access: { state, payments },
    limits: { maxKeys },
    baseUrl,
    summary: {
      activeCount: items.filter((item) => item.status === "active").length,
      spentThisMonth:
        currencyCode === null ? null : toMoney(totalSpentMinor, currencyCode),
    },
  };
};
