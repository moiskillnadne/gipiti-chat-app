import type { Metadata } from "next";
import type { ReactElement } from "react";

import { buildLegalMetadata } from "@/app/(legal)/legal/_lib/legal-metadata";
import { SupportView } from "@/components/site-v2/legal/support-view";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("support");

export default function SiteV2SupportPage(): ReactElement {
  return <SupportView />;
}
