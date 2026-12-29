import type { ReactElement, ReactNode } from "react";

import { SiteExperiment } from "@/components/experiments/site-experiment";

export default function LegalLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return (
    <>
      <SiteExperiment variant="old" />
      {children}
    </>
  );
}
