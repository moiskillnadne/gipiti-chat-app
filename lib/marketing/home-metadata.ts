import type { Metadata } from "next";

import { catalogModelCountFloor } from "@/lib/marketing/models-catalog";

/** Title, description and canonical of the home page, in both of its versions. */
export const homeMetadata: Metadata = {
  title: {
    absolute: "GIPITI (Джипити) — AI-чат с ChatGPT, Gemini, Claude и Grok",
  },
  description: `GIPITI (Джипити) — AI-чат на русском: ChatGPT, Gemini, Claude, Grok и ещё ${catalogModelCountFloor}+ моделей. Работает в России, оплата в рублях.`,
  alternates: {
    canonical: "https://gipiti.ru",
  },
};
