import type { Metadata } from "next";

import { AuthPageLayout } from "@/components/auth-page-layout";

import { ExternalStepScreen } from "../../_components/external/external-step-screen";
import { loadStepForPage } from "../../_components/external/load-step-for-page";
import { buildStepMetadata } from "../../_components/external/step-metadata";

export async function generateMetadata(): Promise<Metadata> {
  return await buildStepMetadata("email");
}

export default async function Page() {
  return (
    <AuthPageLayout>
      <ExternalStepScreen look="old" step={await loadStepForPage()} />
    </AuthPageLayout>
  );
}
