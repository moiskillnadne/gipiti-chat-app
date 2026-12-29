import type { Metadata } from "next";
import type { ReactElement } from "react";

import { buildLegalMetadata } from "@/app/(legal)/legal/_lib/legal-metadata";
import { RequisitesView } from "@/components/site-v2/legal/requisites-view";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("requisites");

export default function SiteV2RequisitesPage(): ReactElement {
  return <RequisitesView />;
}
