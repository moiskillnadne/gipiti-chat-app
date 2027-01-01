import type { ReactElement, ReactNode } from "react";

import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { SitePage } from "@/components/site-v2/site-page";
import type { AppPageVariant } from "@/lib/app-release/device";
import type { AppRelease } from "@/lib/app-release/release-schema";
import { useTranslations } from "@/lib/i18n/translate";

import { AndroidView } from "./android-view";
import { DesktopView } from "./desktop-view";
import { DeviceSwitch } from "./device-switch";
import { DownloadProvider } from "./download-state";
import { IosView } from "./ios-view";
import { type AppPageFacts, useAppPageFacts } from "./page-model";
import { UnavailableView } from "./unavailable-view";
import { UpdateView } from "./update-view";

const renderVariant = (
  variant: AppPageVariant,
  facts: AppPageFacts
): ReactNode => {
  if (variant === "ios") {
    return <IosView />;
  }
  if (variant === "unavailable") {
    return <UnavailableView facts={facts} />;
  }
  if (variant === "update") {
    return <UpdateView facts={facts} />;
  }
  if (variant === "desktop") {
    return <DesktopView facts={facts} />;
  }

  return <AndroidView facts={facts} isInApp={variant === "in_app"} />;
};

export const AppPageView = ({
  release,
  variant,
  alternatives,
  isFromApp,
}: {
  release: AppRelease;
  variant: AppPageVariant;
  /** Other pages the browser may turn out to need. */
  alternatives: readonly AppPageVariant[];
  isFromApp: boolean;
}): ReactElement => {
  const t = useTranslations("appPage");
  const facts = useAppPageFacts(release);
  const views = Object.fromEntries(
    [variant, ...alternatives].map((name) => [name, renderVariant(name, facts)])
  );

  return (
    <SitePage>
      <Breadcrumbs items={[{ label: t("breadcrumb") }]} />
      <DownloadProvider>
        <DeviceSwitch isFromApp={isFromApp} variant={variant} views={views} />
      </DownloadProvider>
    </SitePage>
  );
};
