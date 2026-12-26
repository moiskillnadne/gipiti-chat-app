// The month's spend needs `GET /me/billing/spending`, which is not merged yet.
export const loadSpendingRowValue = (): Promise<string | null> =>
  Promise.resolve(null);
