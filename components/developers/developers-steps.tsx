import Link from "next/link";

import { developersStepsSection } from "@/lib/marketing/developers-content";

import { DevelopersSection } from "./developers-section";

type Step = (typeof developersStepsSection.steps)[number];

/** The text, with the quoted link label (`«label»`) turned into the link. */
export const StepText = ({
  step,
  linkClassName = "text-indigo-400 underline-offset-2 hover:text-indigo-300 hover:underline",
}: {
  step: Step;
  linkClassName?: string;
}) => {
  const link = "link" in step ? step.link : undefined;
  const quoted = link ? `«${link.label}»` : "";
  const [before, after] = link ? step.text.split(quoted) : [step.text, ""];

  if (!link || after === undefined) {
    return step.text;
  }

  return (
    <>
      {before}
      <Link className={linkClassName} href={link.href} prefetch={false}>
        {quoted}
      </Link>
      {after}
    </>
  );
};

export const DevelopersSteps = () => (
  <DevelopersSection id="developers-steps" title={developersStepsSection.title}>
    <ol className="grid gap-6 md:grid-cols-3">
      {developersStepsSection.steps.map((step, index) => (
        <li
          className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6"
          key={step.title}
        >
          <span
            aria-hidden="true"
            className="mb-4 inline-flex size-9 items-center justify-center rounded-full bg-indigo-500/15 font-semibold text-indigo-300"
          >
            {index + 1}
          </span>
          <h3 className="mb-2 font-semibold text-lg text-white">
            {step.title}
          </h3>
          <p className="text-sm text-zinc-400 leading-relaxed">
            <StepText step={step} />
          </p>
        </li>
      ))}
    </ol>
  </DevelopersSection>
);
