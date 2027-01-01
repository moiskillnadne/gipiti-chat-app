"use client";

import { Download } from "lucide-react";
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import { track } from "@/client/shared/analytics/analytics";
import type { AppAbi } from "@/lib/app-release/release-schema";

import styles from "./app-page.module.css";

const DOWNLOAD_PATHS: Record<AppAbi, string> = {
  "arm64-v8a": "/app/android",
  "armeabi-v7a": "/app/android-32",
};

const EVENT_FILES = { "arm64-v8a": "arm64", "armeabi-v7a": "armv7" } as const;

type DownloadContextValue = {
  /** The file whose download was started, if one was. */
  startedAbi: AppAbi | null;
  start: (abi: AppAbi) => void;
};

const DownloadContext = createContext<DownloadContextValue | null>(null);

/** Gives the links inside it one state: a download was started. */
export const DownloadProvider = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => {
  const [startedAbi, setStartedAbi] = useState<AppAbi | null>(null);

  return (
    <DownloadContext.Provider value={{ startedAbi, start: setStartedAbi }}>
      {children}
    </DownloadContext.Provider>
  );
};

/** One of two pieces of the page: before a download was started, and after. */
export const DownloadSwap = ({
  before,
  after,
}: {
  before: ReactNode;
  after: ReactNode;
}): ReactNode => (useContext(DownloadContext)?.startedAbi ? after : before);

/** A plain link to the file: it works without JavaScript. */
export const DownloadLink = ({
  abi,
  placement,
  className,
  children,
}: {
  abi: AppAbi;
  placement: "hero" | "steps" | "retry";
  className?: string;
  children: ReactNode;
}): ReactElement => {
  const download = useContext(DownloadContext);

  const handleClick = (): void => {
    track("app_download_clicked", { file: EVENT_FILES[abi], placement });
    // Later: a link taken off the page before the browser follows it leads nowhere.
    setTimeout(() => download?.start(abi), 0);
  };

  return (
    <a className={className} href={DOWNLOAD_PATHS[abi]} onClick={handleClick}>
      {children}
    </a>
  );
};

export type DownloadStatusTexts = {
  title: string;
  hint: string;
  notStarted: string;
  again: string;
};

/**
 * «Файл скачивается», with the same file once more. The live region is always
 * on the page and is filled by the click, or it would not be announced; it takes
 * the focus of the link that the click removes.
 */
export const DownloadStatus = ({
  texts,
}: {
  texts: DownloadStatusTexts;
}): ReactElement => {
  const startedAbi = useContext(DownloadContext)?.startedAbi;
  const regionRef = useRef<HTMLOutputElement>(null);
  const isStarted = Boolean(startedAbi);

  useEffect(() => {
    if (isStarted) {
      regionRef.current?.focus();
    }
  }, [isStarted]);

  return (
    <>
      <output
        className={startedAbi ? styles.status : undefined}
        ref={regionRef}
        tabIndex={-1}
      >
        {startedAbi && (
          <>
            <span className={styles.statusIcon}>
              <Download aria-hidden="true" size={18} />
            </span>
            <span>
              <b>{texts.title}</b>
              <span className={styles.hint}>{texts.hint}</span>
            </span>
          </>
        )}
      </output>
      {startedAbi && (
        <p className={styles.retry}>
          {texts.notStarted}{" "}
          <DownloadLink abi={startedAbi} placement="retry">
            {texts.again}
          </DownloadLink>
        </p>
      )}
    </>
  );
};
