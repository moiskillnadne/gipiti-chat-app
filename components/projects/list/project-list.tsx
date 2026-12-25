import type { ReactNode } from "react";

import { SectionHeading } from "./section-heading";

type ProjectListProps = {
  title?: string;
  count?: number | string;
  children: ReactNode;
};

/** A titled group of rows: bare on a phone, a card from 768px. */
export function ProjectList({ title, count, children }: ProjectListProps) {
  return (
    <section>
      {title ? <SectionHeading count={count} title={title} /> : null}
      <ul className="md:overflow-clip md:rounded-[16px] md:border md:border-rule md:bg-card">
        {children}
      </ul>
    </section>
  );
}
