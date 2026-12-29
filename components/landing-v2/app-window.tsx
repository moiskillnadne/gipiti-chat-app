"use client";

import { ArrowUp } from "lucide-react";
import Image from "next/image";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";

import {
  type LandingTaskId,
  landingV2Examples,
  landingV2Tasks,
  landingV2Window,
} from "@/lib/marketing/landing-v2-content";

import { usePrompt } from "./prompt-context";
import { taskPanelId, taskTabId } from "./task-tabs";
import { VisibleVideo } from "./visible-video";
import styles from "./window.module.css";

const IMAGE_SIZES = "(max-width: 900px) calc(100vw - 64px), 800px";

const AnswerList = ({
  intro,
  steps,
}: {
  intro: string;
  steps: { label: string; text: string }[];
}): ReactElement => (
  <div className={styles.answer}>
    {intro}
    <ol>
      {steps.map((step) => (
        <li key={step.label}>
          <b>{step.label}</b> {step.text}
        </li>
      ))}
    </ol>
  </div>
);

/** What the window shows for a task, under the visitor's message. */
const renderResult = (
  taskId: LandingTaskId,
  isActive: boolean,
  hasBeenShown: boolean
): ReactNode => {
  const { window: examples } = landingV2Examples;

  if (taskId === "text") {
    return <AnswerList {...examples.text} />;
  }
  if (taskId === "file") {
    return <AnswerList {...examples.file} />;
  }
  // Media of a view nobody opened yet is not downloaded.
  if (!hasBeenShown) {
    return <div className={styles.media} />;
  }
  if (taskId === "image") {
    return (
      <div className={styles.media}>
        <Image
          alt={examples.image.alt}
          fetchPriority="high"
          fill
          loading="eager"
          sizes={IMAGE_SIZES}
          src={examples.image.src}
        />
      </div>
    );
  }
  return (
    <div className={styles.media}>
      <VisibleVideo isActive={isActive} video={examples.video} />
    </div>
  );
};

/** A picture of the app that follows the task tabs. */
export const AppWindow = (): ReactElement => {
  const { taskIndex, taskModelName } = usePrompt();
  const [shownIndexes, setShownIndexes] = useState([taskIndex]);

  useEffect(() => {
    setShownIndexes((shown) =>
      shown.includes(taskIndex) ? shown : [...shown, taskIndex]
    );
  }, [taskIndex]);

  return (
    <div className={styles.window} data-section="app_window">
      <aside
        aria-label={landingV2Window.sidebarLabel}
        className={styles.sidebar}
      >
        <b>GIPITI</b>
        <div className={styles.newChat}>{landingV2Window.newChat}</div>
        <span>{landingV2Window.projects}</span>
        <span>{landingV2Window.library}</span>
        <small>{landingV2Window.today}</small>
        {landingV2Tasks.map((task, index) => (
          <span data-on={index === taskIndex || undefined} key={task.id}>
            {task.chatTitle}
          </span>
        ))}
        <div className={styles.account}>
          <i aria-hidden="true" />
          {landingV2Window.account}
        </div>
      </aside>
      <div className={styles.main}>
        <div className={styles.views}>
          {landingV2Tasks.map((task, index) => (
            <div
              aria-labelledby={taskTabId(task.id)}
              className={styles.view}
              data-on={index === taskIndex || undefined}
              id={taskPanelId(task.id)}
              key={task.id}
              role="tabpanel"
            >
              {task.id === "file" && (
                <div className={styles.attachment}>
                  {landingV2Examples.window.file.attachment}
                </div>
              )}
              <div className={styles.bubble}>
                {task.id === "file"
                  ? landingV2Examples.window.file.question
                  : task.prompt}
              </div>
              {renderResult(
                task.id,
                index === taskIndex,
                shownIndexes.includes(index)
              )}
            </div>
          ))}
        </div>
        <div aria-hidden="true" className={styles.composer}>
          <span className={styles.chip}>
            <i />
            {taskModelName}
          </span>
          <span className={styles.placeholder}>
            {landingV2Window.composerPlaceholder}
          </span>
          <span className={styles.send}>
            <ArrowUp size={18} />
          </span>
        </div>
      </div>
    </div>
  );
};
