"use client";

import type { ReactElement } from "react";
import shared from "@/components/site-v2/shared.module.css";
import {
  type LandingRepeat,
  landingV2TasksSection,
} from "@/lib/marketing/landing-v2-content";
import { usePrompt } from "./prompt-context";

/** «Сделать так же»: puts the example's prompt into the field at the top. */
export const RepeatButton = ({
  example,
}: {
  example: LandingRepeat;
}): ReactElement => {
  const { repeat } = usePrompt();

  return (
    <button
      className={shared.textLink}
      onClick={() => repeat(example)}
      type="button"
    >
      {landingV2TasksSection.repeat}
    </button>
  );
};
