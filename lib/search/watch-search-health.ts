import { waitUntil } from "@vercel/functions";

import { isProductionDeployment } from "@/server/env";
import { countInWindow } from "@/server/modules/alerts/count-in-window";
import type { OpsAlert } from "@/server/modules/alerts/ops-alert";
import {
  scheduleOpsAlert,
  sendOpsAlert,
} from "@/server/modules/alerts/send-ops-alert";

import {
  classifySearchFailure,
  type SearchFailure,
} from "./classify-search-failure";

/**
 * Tells the owner when web search stops working: at once when
 * AI Gateway refuses us, after several failures when a lookup only fails.
 * Everything runs in the background: the tool's answer is never delayed or
 * changed.
 */

/**
 * A failure counts once per user and minute, so a burst of parallel calls or
 * retries is one. Five is then a lasting outage or several users.
 */
export const SEARCH_FAILURE_LIMIT = 5;
const SEARCH_FAILURE_WINDOW_SECONDS = 30 * 60;
const MINUTE_MS = 60 * 1000;
/** A broken search stays broken for hours: do not repeat what is known. */
const ALERT_QUIET_SECONDS = 6 * 60 * 60;

type RefusedCode = Extract<SearchFailure, { kind: "refused" }>["code"];
type UnavailableCode = Extract<SearchFailure, { kind: "unavailable" }>["code"];

const NOBODY_CAN_SEARCH =
  "Поиск и чтение страниц в чате не работают ни у кого. За неудачные запросы деньги с пользователей не списываются.";

const toRefusedAlert = (code: RefusedCode): OpsAlert => {
  const isMoney = code === 402;

  return {
    key: "search-account-refused",
    title: isMoney
      ? "Поиск в чате не работает: AI Gateway отказывает из-за баланса"
      : "Поиск в чате не работает: AI Gateway не принимает наш доступ",
    message: isMoney
      ? `${NOBODY_CAN_SEARCH} Пополните баланс AI Gateway в Vercel. Если там задан лимит расходов, проверьте и его.`
      : `${NOBODY_CAN_SEARCH} Проверьте доступ к AI Gateway в Vercel.`,
    details: { code },
    dedupeId: String(code),
    dedupeSeconds: ALERT_QUIET_SECONDS,
  };
};

const toUnavailableAlert = (
  count: number,
  lastCode: UnavailableCode
): OpsAlert => ({
  key: "search-unavailable",
  title: "Поиск в чате часто не отвечает",
  message:
    "Поиск идёт через AI Gateway (Exa), вероятно, сбой там. За неудачные запросы деньги с пользователей не списываются. Посмотрите логи Vercel по «Web search error» и «URL extraction error».",
  details: {
    count,
    windowMinutes: SEARCH_FAILURE_WINDOW_SECONDS / 60,
    lastCode,
  },
  dedupeSeconds: ALERT_QUIET_SECONDS,
});

const countAndAlert = async (
  member: string,
  code: UnavailableCode
): Promise<void> => {
  try {
    const { count, isNew } = await countInWindow({
      key: "search-health:search-unavailable",
      member,
      windowSeconds: SEARCH_FAILURE_WINDOW_SECONDS,
      logPrefix: "[search-health]",
    });
    // A repeat of a counted member says nothing new: without this, every
    // further failure would write another `[ops-alert]` line.
    if (isNew && count >= SEARCH_FAILURE_LIMIT) {
      await sendOpsAlert(toUnavailableAlert(count, code));
    }
  } catch (error) {
    console.warn("[search-health] a failure was not counted", {
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};

/** For the `catch` of a search tool, after its check for a stopped turn. */
export const watchSearchFailure = ({
  error,
  userId,
  isPageRead = false,
}: {
  error: unknown;
  /** Only tells users apart in the count; it never gets into an alert. */
  userId: string;
  isPageRead?: boolean;
}): void => {
  try {
    const failure = classifySearchFailure(error, { isPageRead });
    if (!failure) {
      return;
    }
    if (failure.kind === "refused") {
      scheduleOpsAlert(toRefusedAlert(failure.code));
      return;
    }
    // Previews may share Redis with production.
    if (!isProductionDeployment) {
      return;
    }
    const minute = Math.floor(Date.now() / MINUTE_MS);
    waitUntil(countAndAlert(`${userId}:${minute}`, failure.code));
  } catch (watchError) {
    console.warn("[search-health] a failure was not reported", {
      errorName: watchError instanceof Error ? watchError.name : "unknown",
    });
  }
};
