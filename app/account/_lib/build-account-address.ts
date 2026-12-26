export type PageSearchParams = Record<string, string | string[] | undefined>;

/** `path` with every query parameter of the old page, repeated ones included. */
export const buildAccountAddress = (
  path: string,
  searchParams: PageSearchParams
): string => {
  const query = new URLSearchParams(
    Object.entries(searchParams).flatMap(([name, value]) =>
      [value ?? []].flat().map((single): [string, string] => [name, single])
    )
  ).toString();

  return query ? `${path}?${query}` : path;
};
