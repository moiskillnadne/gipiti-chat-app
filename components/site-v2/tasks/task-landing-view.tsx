import { Clapperboard } from "lucide-react";
import type { ReactElement } from "react";

import { SectionViews } from "@/components/analytics/section-views";
import { Breadcrumbs } from "@/components/site-v2/breadcrumbs";
import { FaqSection } from "@/components/site-v2/faq-section";
import { FinalCall } from "@/components/site-v2/final-call";
import { JsonLdScripts } from "@/components/site-v2/models/json-ld-scripts";
import { OtherModels } from "@/components/site-v2/models/landing/other-models";
import { SitePage } from "@/components/site-v2/site-page";
import { toFaqQuestionId } from "@/lib/experiments/analytics-page-id";
import { getModelLandingBySlug } from "@/lib/marketing/model-landings";
import type { LandingModelChip } from "@/lib/marketing/model-landings/types";
import { taskLandings } from "@/lib/marketing/task-landings";
import { taskPageContent } from "@/lib/marketing/task-landings/page-content";
import type { TaskLanding } from "@/lib/marketing/task-landings/types";
import {
  buildTaskBreadcrumbJsonLd,
  buildTaskFaqJsonLd,
} from "@/lib/marketing/task-landings-seo";

import { TaskExamples } from "./task-examples";
import { TaskHero } from "./task-hero";
import { OtherTasks, TaskPrice } from "./task-price";
import { TaskBenefits, TaskSteps } from "./task-steps";

const toModelChips = ({ models }: TaskLanding): LandingModelChip[] =>
  models.flatMap(({ slug, note }) => {
    const model = getModelLandingBySlug(slug);

    return model
      ? [{ name: model.name, tag: note, href: `/models/${slug}` }]
      : [];
  });

export const TaskLandingView = ({
  landing,
  usdRubRate,
}: {
  landing: TaskLanding;
  usdRubRate: number | null;
}): ReactElement => {
  const trackingPage = `task_${landing.id}`;

  return (
    <>
      <JsonLdScripts
        items={[
          buildTaskBreadcrumbJsonLd(landing),
          buildTaskFaqJsonLd(landing),
        ]}
      />
      <SitePage>
        <Breadcrumbs items={[{ label: landing.name }]} />
        <TaskHero landing={landing} />
        <TaskSteps landing={landing} />
        <TaskExamples landing={landing} />
        <TaskBenefits landing={landing} />
        <OtherModels
          // Only video models have no still of their own.
          blankIcon={<Clapperboard size={24} strokeWidth={1.6} />}
          catalogLink={{
            label: taskPageContent.catalogLink,
            href: landing.catalogHref,
          }}
          chips={toModelChips(landing)}
          lead={landing.modelsLead}
          title={landing.modelsTitle}
        />
        <TaskPrice landing={landing} usdRubRate={usdRubRate} />
        <FaqSection
          items={landing.faq.map((item, position) => ({
            id: toFaqQuestionId(position),
            ...item,
          }))}
          title={taskPageContent.faqTitle}
          trackingPage={trackingPage}
        />
        <OtherTasks
          landings={taskLandings.filter((other) => other.id !== landing.id)}
        />
        <FinalCall
          action={{ label: landing.ctaLabel, placement: "task_landing_cta" }}
          lead={taskPageContent.finalLead}
          note={taskPageContent.finalNote}
          title={landing.finalTitle}
        />
      </SitePage>
      {/* After the sections it reports. */}
      <SectionViews page={trackingPage} />
    </>
  );
};
