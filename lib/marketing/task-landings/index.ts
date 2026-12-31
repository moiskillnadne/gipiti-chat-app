import type { TaskLandingId } from "@/lib/marketing/task-landing-links";

import { animateTaskLanding } from "./animate";
import { photoTaskLanding } from "./photo";
import { presentationsTaskLanding } from "./presentations";
import type { TaskLanding } from "./types";
import { videoTaskLanding } from "./video";

const landingsById: Record<TaskLandingId, TaskLanding> = {
  photo: photoTaskLanding,
  animate: animateTaskLanding,
  video: videoTaskLanding,
  presentations: presentationsTaskLanding,
};

export const taskLandings: readonly TaskLanding[] = Object.values(landingsById);

export const getTaskLanding = (id: TaskLandingId): TaskLanding =>
  landingsById[id];

export const getTaskLandingByPath = (path: string): TaskLanding | undefined =>
  taskLandings.find((landing) => landing.path === path);
