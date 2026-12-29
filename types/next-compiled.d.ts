// Next bundles path-to-regexp without type declarations. The routing rules of
// `next.config.ts` are tested with the same matcher Next uses.
declare module "next/dist/compiled/path-to-regexp" {
  export function pathToRegexp(path: string): RegExp;
}

// The `web-vitals` build Next ships and ships no types for. Only what the home
// pages use.
declare module "next/dist/compiled/web-vitals" {
  type Metric = { name: string; value: number };
  type Observe = (
    onReport: (metric: Metric) => void,
    options?: { reportAllChanges?: boolean }
  ) => void;

  export const onCLS: Observe;
  export const onINP: Observe;
  export const onLCP: Observe;
}
