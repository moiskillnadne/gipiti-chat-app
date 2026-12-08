// Next bundles path-to-regexp without type declarations. The routing rules of
// `next.config.ts` are tested with the same matcher Next uses.
declare module "next/dist/compiled/path-to-regexp" {
  export function pathToRegexp(path: string): RegExp;
}
