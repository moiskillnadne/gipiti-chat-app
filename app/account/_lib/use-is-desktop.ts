"use client";

import { useSyncExternalStore } from "react";

/** Tailwind's `lg`, where the account shows the column beside the section. */
const DESKTOP_QUERY = "(min-width: 1024px)";

const subscribe = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", onChange);

  return () => query.removeEventListener("change", onChange);
};

const getSnapshot = (): boolean => window.matchMedia(DESKTOP_QUERY).matches;

/** The server cannot know the width, so nothing is desktop until hydrated. */
const getServerSnapshot = (): boolean => false;

export const useIsDesktop = (): boolean =>
  useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
