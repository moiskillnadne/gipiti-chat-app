"use client";

import type { KeyboardEvent, ReactElement } from "react";

import { getTabIndexForKey } from "@/components/landing/tab-keyboard";
import {
  landingV2Hero,
  landingV2Tasks,
} from "@/lib/marketing/landing-v2-content";

import styles from "./hero.module.css";
import { usePrompt } from "./prompt-context";

export const taskTabId = (taskId: string): string => `task-tab-${taskId}`;
export const taskPanelId = (taskId: string): string => `task-panel-${taskId}`;

export const TaskTabs = (): ReactElement => {
  const { taskIndex, selectTask } = usePrompt();

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    const nextIndex = getTabIndexForKey(
      event.key,
      taskIndex,
      landingV2Tasks.length
    );
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    selectTask(nextIndex);
    document.getElementById(taskTabId(landingV2Tasks[nextIndex].id))?.focus();
  };

  return (
    <div
      aria-label={landingV2Hero.tabsLabel}
      className={styles.tabs}
      role="tablist"
    >
      {landingV2Tasks.map((task, index) => (
        <button
          aria-controls={taskPanelId(task.id)}
          aria-selected={index === taskIndex}
          className={styles.tab}
          id={taskTabId(task.id)}
          key={task.id}
          onClick={() => selectTask(index)}
          onKeyDown={handleKeyDown}
          role="tab"
          tabIndex={index === taskIndex ? 0 : -1}
          type="button"
        >
          {task.tab}
        </button>
      ))}
    </div>
  );
};
