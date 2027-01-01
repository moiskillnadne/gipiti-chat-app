import type { ReactElement, ReactNode } from "react";

/**
 * The page of the Android app: the look of the new public site, outside its A/B
 * test. One version for everyone, and no `SiteExperiment`.
 */
export default function AppPageLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <>
      {/* As in `app/(tasks)/layout.tsx`: the header could not stick otherwise. */}
      <style>
        {
          "html, body { background-color: var(--paper); } body { overflow: visible; }"
        }
      </style>
      {children}
    </>
  );
}
