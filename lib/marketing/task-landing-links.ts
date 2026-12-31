/**
 * Addresses and names of the landings by task. Kept apart from their copy: the
 * old footer is a client component and `proxy.ts` asks which paths have a
 * Markdown view, and neither may pull the copy in.
 */

export const TASK_LANDING_PATHS = {
  photo: "/neiroset-dlya-foto",
  animate: "/neiroset-dlya-ozhivleniya-foto",
  video: "/neiroset-dlya-video",
  presentations: "/neiroset-dlya-prezentaciy",
} as const;

export type TaskLandingId = keyof typeof TASK_LANDING_PATHS;

export type TaskLandingLink = {
  id: TaskLandingId;
  label: string;
  href: string;
};

const toLink = (id: TaskLandingId, label: string): TaskLandingLink => ({
  id,
  label,
  href: TASK_LANDING_PATHS[id],
});

/** The footer's column in both versions of the public site. */
export const taskLandingLinks: readonly TaskLandingLink[] = [
  toLink("photo", "Нейросеть для фото"),
  toLink("animate", "Оживление фото"),
  toLink("video", "Создание видео"),
  toLink("presentations", "Презентации"),
];

export const taskLandingsLabel = "Задачи";

export const isTaskLandingPath = (pathname: string): boolean =>
  taskLandingLinks.some((link) => link.href === pathname);
