import type { ReactNode } from "react";

type DevelopersSectionProps = {
  /** Used for `aria-labelledby` and as the anchor of the heading. */
  id: string;
  title: string;
  lede?: string;
  /** The text column is narrower for prose and FAQ. */
  isNarrow?: boolean;
  children: ReactNode;
};

/** The shared frame of a hub section: padding, one `<h2>` and an optional lede. */
export const DevelopersSection = ({
  id,
  title,
  lede,
  isNarrow = false,
  children,
}: DevelopersSectionProps) => (
  <section
    aria-labelledby={id}
    className="px-4 py-14"
    data-section={id.replace("developers-", "")}
  >
    <div className={`mx-auto ${isNarrow ? "max-w-3xl" : "max-w-6xl"}`}>
      <h2
        className="mb-3 font-bold text-3xl text-white tracking-tight md:text-4xl"
        id={id}
      >
        {title}
      </h2>
      {lede ? (
        <p className="mb-8 max-w-2xl text-lg text-zinc-400 leading-relaxed">
          {lede}
        </p>
      ) : (
        <div className="mb-8" />
      )}
      {children}
    </div>
  </section>
);
