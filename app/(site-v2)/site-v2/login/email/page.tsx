import type { Metadata } from "next";
import type { ReactElement } from "react";

import { ExternalStepScreen } from "@/app/(auth)/_components/external/external-step-screen";
import { loadStepForPage } from "@/app/(auth)/_components/external/load-step-for-page";
import { buildStepMetadata } from "@/app/(auth)/_components/external/step-metadata";
import { AuthShell } from "@/components/site-v2/auth/auth-shell";
import { authMediaRegister } from "@/lib/marketing/site-v2-auth-content";

export async function generateMetadata(): Promise<Metadata> {
  return await buildStepMetadata("email");
}

export default async function Page(): Promise<ReactElement> {
  const step = await loadStepForPage();

  return (
    <AuthShell media={authMediaRegister}>
      <ExternalStepScreen look="new" step={step} />
    </AuthShell>
  );
}
