import Link from "next/link";
import type { ReactElement } from "react";

import {
  type CategoryGuide,
  getGuideModelLinks,
} from "@/lib/marketing/category-guides";

export const ModelsCategoryGuide = ({
  guide,
}: {
  guide: CategoryGuide;
}): ReactElement => (
  <section
    className="mx-auto grid max-w-6xl gap-10 px-4 pt-14 md:grid-cols-2"
    data-section="guide"
  >
    <div>
      <h2 className="mb-4 font-bold text-2xl text-white">{guide.tasksTitle}</h2>
      <p className="mb-4 text-zinc-400 leading-relaxed">{guide.tasksLead}</p>
      <ul className="list-disc space-y-2 pl-5 text-zinc-300 leading-relaxed">
        {guide.tasks.map((task) => (
          <li key={task}>{task}</li>
        ))}
      </ul>
    </div>
    <div>
      <h2 className="mb-4 font-bold text-2xl text-white">
        {guide.modelsTitle}
      </h2>
      <ul className="mb-4 space-y-2 text-zinc-400 leading-relaxed">
        {getGuideModelLinks(guide).map((model) => (
          <li key={model.href}>
            <Link
              className="font-medium text-zinc-100 underline decoration-zinc-700 underline-offset-4 hover:decoration-zinc-300"
              href={model.href}
              prefetch={false}
            >
              {model.name}
            </Link>{" "}
            — {model.note}
          </li>
        ))}
      </ul>
      <p className="text-zinc-400 leading-relaxed">{guide.modelsNote}</p>
    </div>
  </section>
);
