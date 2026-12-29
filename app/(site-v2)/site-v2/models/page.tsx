import type { Metadata } from "next";
import type { ReactElement } from "react";

import { CatalogView } from "@/components/site-v2/models/catalog-view";
import { JsonLdScripts } from "@/components/site-v2/models/json-ld-scripts";
import {
  catalogBreadcrumbJsonLd,
  catalogModelsJsonLd,
} from "@/lib/marketing/models-json-ld";
import { modelsCatalogMetadata } from "@/lib/marketing/models-metadata";

export const dynamic = "force-static";
export const revalidate = 3600;

export const metadata: Metadata = modelsCatalogMetadata;

export default function ModelsCatalogPage(): ReactElement {
  return (
    <>
      <JsonLdScripts items={[catalogBreadcrumbJsonLd, catalogModelsJsonLd]} />
      <CatalogView />
    </>
  );
}
