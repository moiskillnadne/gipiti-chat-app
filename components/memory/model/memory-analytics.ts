import type { AnalyticsEventProps } from "@/core/analytics/events";

import type { MemoryProjectId } from "./scope";

type ForgottenProps = AnalyticsEventProps<"memory_fact_forgotten">;

export const toMemoryScope = (
  projectId: MemoryProjectId
): ForgottenProps["scope"] => (projectId ? "project" : "account");

/** The wire's origin is an open set: whatever the user did not write is "chat". */
export const toFactOrigin = (origin: string): ForgottenProps["origin"] =>
  origin === "user" ? "user" : "chat";
