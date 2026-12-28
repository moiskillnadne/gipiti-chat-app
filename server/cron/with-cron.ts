import { isAuthorizedCronRequest } from "@/server/cron/is-authorized-cron-request";
import { describeErrorSafely } from "@/server/modules/alerts/describe-error-safely";
import type { OpsAlertDetails } from "@/server/modules/alerts/ops-alert";
import {
  scheduleOpsAlert,
  sendOpsAlert,
} from "@/server/modules/alerts/send-ops-alert";

const ALERT_KEY = "cron-failed";

/** A failure a cron job reports on purpose, with what the alert should show. */
export class CronFailureError extends Error {
  readonly details: OpsAlertDetails;

  constructor(message: string, details: OpsAlertDetails = {}) {
    super(message);
    this.name = "CronFailureError";
    this.details = details;
  }
}

type CronOptions = {
  /** The folder under `app/api/cron/`. */
  name: string;
  /** Returns the answer body; a `failedCount` above zero raises an alert. */
  run: () => Promise<object>;
  /** The `error` of the 500 answer. */
  failureMessage?: string;
  /** What is logged for a thrown error. */
  describeFailure?: (error: unknown) => unknown;
};

const readFailedCount = (body: object): number =>
  "failedCount" in body && typeof body.failedCount === "number"
    ? body.failedCount
    : 0;

/** `?test=1`: sends a test alert instead of running the job. */
const sendTestAlert = async (name: string): Promise<Response> => {
  const outcome = await sendOpsAlert({
    key: "ops-alert-test",
    dedupeId: String(Date.now()),
    title: "Проверка оповещений",
    message: "Это тестовое сообщение, ничего не сломалось.",
    details: { cron: name },
  });

  return Response.json({ outcome });
};

/**
 * One frame for every cron route: the secret check, one log line with the
 * duration, an alert on a throw or a reported failure, and HTTP 500 on a throw
 * so that Vercel shows the run as failed.
 */
export const withCron =
  ({
    name,
    run,
    failureMessage = `Cron ${name} failed`,
    describeFailure = (error) => error,
  }: CronOptions) =>
  async (request: Request): Promise<Response> => {
    if (!isAuthorizedCronRequest(request)) {
      return new Response("Unauthorized", { status: 401 });
    }
    if (new URL(request.url).searchParams.get("test") === "1") {
      return await sendTestAlert(name);
    }

    const startedAt = Date.now();
    const logRun = (isOk: boolean, failedCount: number): void => {
      console.log("[cron] run", {
        name,
        isOk,
        failedCount,
        durationMs: Date.now() - startedAt,
      });
    };

    try {
      const body = await run();
      const failedCount = readFailedCount(body);
      logRun(true, failedCount);
      if (failedCount > 0) {
        scheduleOpsAlert({
          key: ALERT_KEY,
          dedupeId: `${name}:partial`,
          title: `Крон ${name}: часть работы не выполнена`,
          message:
            "Крон прошёл, но часть записей обработать не удалось. Это может касаться подписок и денег. Посмотрите логи этого крона в Vercel.",
          details: { cron: name, failedCount },
        });
      }

      return Response.json(body);
    } catch (error) {
      console.error(`[cron] ${failureMessage}`, describeFailure(error));
      logRun(false, 0);
      scheduleOpsAlert({
        key: ALERT_KEY,
        dedupeId: name,
        title: `Крон ${name} не выполнился`,
        message:
          "Плановая задача упала целиком. Если так повторяется, подписки, курс валют или очистка не обновляются. Посмотрите логи этого крона в Vercel.",
        details: {
          cron: name,
          durationMs: Date.now() - startedAt,
          ...(error instanceof CronFailureError
            ? error.details
            : describeErrorSafely(error)),
        },
      });

      return Response.json({ error: failureMessage }, { status: 500 });
    }
  };
