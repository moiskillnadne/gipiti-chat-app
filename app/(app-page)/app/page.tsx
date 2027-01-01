import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";

import { AppPageView } from "@/components/app-page/app-page-view";
import { JsonLdScripts } from "@/components/site-v2/models/json-ld-scripts";
import {
  type AppPageVariant,
  detectDevice,
  mayBeIpad,
  resolveVariant,
} from "@/lib/app-release/device";
import { getTranslations } from "@/lib/i18n/translate";
import { readAppPageFlag } from "@/server/flags";

import { buildAppPageJsonLd, buildAppPageMetadata } from "./_lib/app-page-seo";
import { loadOfferedRelease } from "./_lib/load-offered-release";

type AppPageProps = {
  searchParams: Promise<{ from?: string | string[] }>;
};

export async function generateMetadata(): Promise<Metadata> {
  // First: see `AppPage`.
  await headers();
  // A 404 says nothing about the page.
  if (!(await loadOfferedRelease(readAppPageFlag))) {
    return {};
  }

  return buildAppPageMetadata(await getTranslations("appPage"));
}

export default async function AppPage({
  searchParams,
}: AppPageProps): Promise<ReactElement> {
  // Before the flag, so that the page is dynamic: asked during a build, the
  // flag's failure would be read as «off», and the 404 would be kept for good.
  const userAgent = (await headers()).get("user-agent") ?? "";
  const release = await loadOfferedRelease(readAppPageFlag);
  if (!release) {
    notFound();
  }

  const isFromApp = (await searchParams).from === "app";
  const device = detectDevice(userAgent);
  const variant = resolveVariant({
    device,
    isFromApp,
    isDownloadPaused: Boolean(release.isDownloadPaused),
  });
  const alternatives: AppPageVariant[] = [
    ...(mayBeIpad(userAgent) && variant !== "ios" ? (["ios"] as const) : []),
    ...(variant === "android" ? (["in_app"] as const) : []),
  ];

  return (
    <>
      <JsonLdScripts items={[buildAppPageJsonLd(release)]} />
      <AppPageView
        alternatives={alternatives}
        isFromApp={isFromApp}
        release={release}
        variant={variant}
      />
    </>
  );
}
