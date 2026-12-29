import type { Metadata } from "next";
import type { ReactElement } from "react";

import { buildLegalMetadata } from "@/app/(legal)/legal/_lib/legal-metadata";
import { OfferDocument } from "@/components/site-v2/legal/offer-document";

export const generateMetadata = (): Promise<Metadata> =>
  buildLegalMetadata("offer");

export default function SiteV2OfferPage(): ReactElement {
  return <OfferDocument />;
}
