"use client";

import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import type { ReactElement } from "react";
import { maskInviteCode } from "@/client/shared/analytics/mask-invite-code";

/** Both tools pass the address of the page; the invite code is taken out. */
export const maskEventUrl = <TEvent extends { url: string }>(
  event: TEvent
): TEvent => ({ ...event, url: maskInviteCode(event.url) });

export const MaskedAnalytics = (): ReactElement => (
  <Analytics beforeSend={maskEventUrl} />
);

export const MaskedSpeedInsights = (): ReactElement => (
  <SpeedInsights beforeSend={maskEventUrl} />
);
