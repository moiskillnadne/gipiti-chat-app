import type { Metadata } from "next";
import type { ReactElement } from "react";

import { buildLegalMetadata } from "@/app/(legal)/legal/_lib/legal-metadata";
import { PrivacyDocument } from "@/components/site-v2/legal/privacy-document";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("privacy");

export default function SiteV2PrivacyPage(): ReactElement {
  return <PrivacyDocument />;
}
