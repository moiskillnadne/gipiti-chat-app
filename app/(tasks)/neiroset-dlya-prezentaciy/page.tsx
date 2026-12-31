import type { Metadata } from "next";
import type { ReactElement } from "react";

import { TaskLandingView } from "@/components/site-v2/tasks/task-landing-view";
import { getTaskLanding } from "@/lib/marketing/task-landings";
import { buildTaskMetadata } from "@/lib/marketing/task-landings-seo";

import { loadUsdRubRate } from "../../(site-v2)/site-v2/_lib/load-usd-rub-rate";

export const revalidate = 3600;

const landing = getTaskLanding("presentations");

export const metadata: Metadata = buildTaskMetadata(landing);

export default async function PresentationsTaskPage(): Promise<ReactElement> {
  const usdRubRate = await loadUsdRubRate();

  return <TaskLandingView landing={landing} usdRubRate={usdRubRate} />;
}
