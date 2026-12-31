import { waitUntil } from "@vercel/functions";

import { isProductionDeployment } from "@/server/env";
import { countInWindow } from "@/server/modules/alerts/count-in-window";
import type { OpsAlert } from "@/server/modules/alerts/ops-alert";
import { sendOpsAlert } from "@/server/modules/alerts/send-ops-alert";
import {
  getIntegrationProvider,
  type IntegrationProviderId,
} from "@/server/modules/integrations/catalog";
import type { IntegrationFailureCode } from "@/server/modules/integrations/integration-error";
import type { OAuthFailureCode } from "@/server/modules/integrations/oauth-client";

/**
 * Tells the owner when a connected service breaks for many. Failures are
 * counted per service in fixed windows (`count-in-window.ts`). The counting and
 * the alert run in the background: they never delay or change the answer.
 */

/**
 * A failure counts once per user (connection) and minute, so a burst of
 * parallel calls or retries is one. Five is then a lasting outage or several
 * users.
 */
export const SERVICE_FAILURE_LIMIT = 5;
const SERVICE_FAILURE_WINDOW_SECONDS = 30 * 60;
const MINUTE_MS = 60 * 1000;
/** Different connections: one user's revoked access must never alert. */
export const LOST_CONNECTION_LIMIT = 3;
/** Longer: people lose access one by one, as they come to use the service. */
const LOST_CONNECTION_WINDOW_SECONDS = 60 * 60;
/** A broken service stays broken for hours: do not repeat what is known. */
const ALERT_QUIET_SECONDS = 6 * 60 * 60;

export type ServiceFailureCode = IntegrationFailureCode | OAuthFailureCode;

type Rule = {
  key: string;
  limit: number;
  windowSeconds: number;
  toTitle: (name: string) => string;
  message: string;
};

const WHAT_TO_DO =
  "Посмотрите логи Vercel по [integrations]. Если сервис сломан надолго, выключите его флаг (названия флагов в docs/ops/integrations.md).";

const SERVICE_UNAVAILABLE: Rule = {
  key: "integration-service-unavailable",
  limit: SERVICE_FAILURE_LIMIT,
  windowSeconds: SERVICE_FAILURE_WINDOW_SECONDS,
  toTitle: (name) => `Сервис ${name} часто не отвечает`,
  message: `Запросы или подключения к сервису не проходят. ${WHAT_TO_DO}`,
};

const ACCESS_LOST: Rule = {
  key: "integration-access-lost",
  limit: LOST_CONNECTION_LIMIT,
  windowSeconds: LOST_CONNECTION_WINDOW_SECONDS,
  toTitle: (name) => `Сервис ${name}: нет доступа у нескольких пользователей`,
  message: `У нескольких подключений закончился доступ или не хватает прав. ${WHAT_TO_DO}`,
};

const toAlert = (
  { key, windowSeconds, toTitle, message }: Rule,
  provider: IntegrationProviderId,
  count: number,
  lastCode: ServiceFailureCode
): OpsAlert => ({
  key,
  title: toTitle(getIntegrationProvider(provider).name),
  message,
  details: {
    provider,
    count,
    windowMinutes: windowSeconds / 60,
    lastCode,
  },
  dedupeId: provider,
  dedupeSeconds: ALERT_QUIET_SECONDS,
});

const countAndAlert = async (
  rule: Rule,
  provider: IntegrationProviderId,
  member: string,
  code: ServiceFailureCode
): Promise<void> => {
  try {
    const { count, isNew } = await countInWindow({
      key: `integration-health:${rule.key}:${provider}`,
      member,
      windowSeconds: rule.windowSeconds,
      logPrefix: "[integrations]",
    });
    // A repeat of a counted member says nothing new: without this, every
    // further failure would write another `[ops-alert]` line.
    if (isNew && count >= rule.limit) {
      await sendOpsAlert(toAlert(rule, provider, count, code));
    }
  } catch (error) {
    console.warn("[integrations] a failure was not counted", {
      provider,
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};

const watch = (
  rule: Rule,
  provider: IntegrationProviderId,
  member: string,
  code: ServiceFailureCode
): void => {
  // Previews may share Redis with production.
  if (!isProductionDeployment) {
    return;
  }
  const counting = countAndAlert(rule, provider, member, code);
  try {
    waitUntil(counting);
  } catch (error) {
    console.warn("[integrations] could not schedule the count", {
      provider,
      errorName: error instanceof Error ? error.name : "unknown",
    });
  }
};

/**
 * A failure on the service's side (`is-service-failure.ts`). `actorId` is the
 * connection, or the user while there is none; it stays in Redis.
 */
export const watchServiceFailure = (
  provider: IntegrationProviderId,
  actorId: string,
  code: ServiceFailureCode
): void => {
  const minute = Math.floor(Date.now() / MINUTE_MS);
  watch(SERVICE_UNAVAILABLE, provider, `${actorId}:${minute}`, code);
};

/** A user without access: each connection counts once. */
export const watchLostAccess = (
  provider: IntegrationProviderId,
  connectionId: string,
  code: IntegrationFailureCode
): void => watch(ACCESS_LOST, provider, connectionId, code);
